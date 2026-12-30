"""Request-scoped agents. Only a selected action can call a local tool."""

import asyncio
import json
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import StreamingResponse


def cpu_sample():
    ticks = [
        int(x) for x in Path("/proc/stat").read_text().splitlines()[0].split()[1:9]
    ]
    return sum(ticks), ticks[3]


async def check_capacity():
    # PSI includes waits caused by our own CPU quota. Check host headroom instead.
    if not Path("/proc/stat").exists():
        return
    total, idle = cpu_sample()
    await asyncio.sleep(0.5)
    end, available = cpu_sample()
    free = int(Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0])
    if free < 850000 or (available - idle) * 4 < end - total:
        raise HTTPException(
            503, "Analysis paused to protect server capacity. Retry shortly."
        )


@dataclass(frozen=True)
class Agent:
    name: str
    task: str

    async def run(self, team, recipient, context, tools, label=None):
        await check_capacity()
        team.emit({"active": self.name, "task": self.task})
        menu = " ".join(f"{key}: {tool[0]}." for key, tool in tools.items())
        prompt = f"You are {self.name}. {self.task} {context} Choose one. {menu}"
        start = time.monotonic()
        key, count, team.model = await team.decide(prompt, tools)
        team.tokens += count
        name, execute = tools[key]
        payload, finding = execute()
        team.send(
            self.name,
            recipient,
            label or name,
            finding,
            round(time.monotonic() - start, 1),
        )
        return key, payload


class Team:
    def __init__(self, decide, emit):
        self.decide = decide
        self.emit = emit
        self.steps = []
        self.tokens = 0
        self.model = ""

    def send(self, sender, recipient, tool, finding, seconds=None):
        step = dict(
            time=datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
            sender=sender,
            recipient=recipient,
            tool=tool,
            finding=finding,
            seconds=seconds,
            kind="agent" if seconds is not None else "rule",
        )
        self.steps.append(step)
        self.emit({"step": step})


def stream(run):
    """One POST, one private event stream. No global subscriber or polling."""

    async def events():
        queue = asyncio.Queue()

        async def execute():
            try:
                result = await run(queue.put_nowait)
                queue.put_nowait({"result": result})
            except HTTPException as error:
                queue.put_nowait({"error": error.detail})
            except Exception:
                queue.put_nowait(
                    {"error": "Review interrupted. Reload before retrying."}
                )

        task = asyncio.create_task(execute())
        try:
            while True:
                try:
                    event = await asyncio.wait_for(queue.get(), 10)
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
                    continue
                yield "data: " + json.dumps(event) + "\n\n"
                if "result" in event or "error" in event:
                    break
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
