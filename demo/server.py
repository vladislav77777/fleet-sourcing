"""One API process. Bearer sessions own a single active request."""
import asyncio
import hashlib
import httpx
import re
import secrets
import time
from collections import deque
from contextlib import asynccontextmanager
from datetime import timedelta
from typing import Literal
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from temporalio.client import WorkflowUpdateFailedError
from temporalio.service import RPCError
from demo import storage
from demo.planning import Review, allocations
from demo.workflow import Procurement, QUEUE


@asynccontextmanager
async def startup(app):
    global client
    await storage.initialize()
    client = await storage.temporal()
    yield


app = FastAPI(lifespan=startup, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "https://vladislav77777.github.io",
        "http://localhost:5173",
        "http://localhost:3000",
    ],
    allow_methods=["POST", "GET"],
    allow_headers=["Authorization", "Content-Type"],
)
traffic = deque(maxlen=1500)
lock = asyncio.Lock()
active = {}


def session(request, heavy=False):
    bearer = request.headers.get("authorization", "")
    if not re.fullmatch(r"Bearer [0-9a-f]{64}", bearer):
        raise HTTPException(401, "Session required")
    now = time.monotonic()
    ip = request.client.host
    if sum(t > now - 60 and addr == ip for t, addr, _ in traffic) >= 120 or (
        heavy and sum(t > now - 60 and h for t, _, h in traffic) >= 5
    ):
        raise HTTPException(429, "Busy. Wait a minute before starting another run.")
    traffic.append((now, ip, heavy))
    return hashlib.sha256(bearer.encode()).hexdigest()


@app.exception_handler(httpx.HTTPError)
async def inventory_unavailable(request, exc):
    return JSONResponse(
        {"detail": "Medusa inventory unavailable. Reload to reconnect."},
        status_code=503,
    )


@app.exception_handler(RPCError)
async def unavailable(request, exc):
    return JSONResponse(
        {"detail": "Reconnecting to Temporal. Reload your request."}, status_code=503
    )


@app.get("/health")
async def health():
    await client.service_client.check_health()
    return {
        "service": "fleet",
        "ready": bool((await storage.inventory())["depots"]),
        "engine": "Temporal",
    }


@app.get("/inventory")
async def stock(request: Request):
    session(request)
    return await storage.inventory()


async def current(key):
    async with await storage.connect() as db:
        row = await (
            await db.execute(
                "SELECT workflow_id FROM fleet_runs WHERE session_id=%s AND created>now()-interval '24 hours'",
                (key,),
            )
        ).fetchone()
    return row[0] if row else None


async def snapshot(wid):
    handle = client.get_workflow_handle(wid)
    state = await handle.query(Procurement.snapshot, rpc_timeout=timedelta(seconds=7))
    if state["status"] != "running":
        active.pop(wid, None)
    return state


@app.get("/run")
async def get_run(request: Request):
    wid = await current(session(request))
    return await snapshot(wid) if wid else None


@app.post("/review")
async def review(request: Request, data: Review):
    key = session(request, True)
    if await storage.current_stock(data.warehouse) != data.stock:
        raise HTTPException(409, "Reload the Medusa inventory before reviewing.")
    if not allocations(data):
        raise HTTPException(409, "No feasible allocation under these limits.")
    async with lock:
        wid = await current(key)
        if wid:
            old = await snapshot(wid)
            if old["status"] not in ("approved", "withdrawn"):
                return old
        for wid, started in list(active.items()):
            if time.monotonic() - started > 600:
                active.pop(wid, None)
        if len(active) >= 3:
            raise HTTPException(429, "The review queue is full. Retry shortly.")
        wid = "fleet-" + secrets.token_hex(16)
        async with await storage.connect() as db:
            await db.execute(
                "DELETE FROM fleet_runs WHERE created<now()-interval '24 hours'"
            )
            await db.execute(
                "DELETE FROM fleet_orders WHERE created<now()-interval '24 hours'"
            )
            await db.execute(
                "INSERT INTO fleet_runs(session_id,workflow_id) VALUES(%s,%s) ON CONFLICT(session_id) DO UPDATE SET workflow_id=EXCLUDED.workflow_id,created=now()",
                (key, wid),
            )
            await client.start_workflow(
                Procurement.run,
                data.model_dump(),
                id=wid,
                task_queue=QUEUE,
                execution_timeout=timedelta(hours=25),
            )
        active[wid] = time.monotonic()
    return await snapshot(wid)


class Command(BaseModel):
    id: str = Field(pattern="^fleet-[0-9a-f]{32}$")
    version: int = Field(ge=0)
    action: Literal["approve", "withdraw", "retry"]


@app.post("/decision")
async def decision(request: Request, cmd: Command):
    wid = await current(session(request))
    if wid != cmd.id:
        raise HTTPException(409, "Request replaced.")
    handle = client.get_workflow_handle(wid)
    state = await snapshot(wid)
    if state["version"] != cmd.version or state["status"] in ("approved", "withdrawn"):
        raise HTTPException(409, "Decision already recorded. Reload the request.")
    try:
        await handle.execute_update(
            Procurement.command, cmd.model_dump(), rpc_timeout=timedelta(seconds=12)
        )
    except WorkflowUpdateFailedError as exc:
        raise HTTPException(409, "Review changed. Reload the request.") from exc
    return await snapshot(wid)
