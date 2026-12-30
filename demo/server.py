"""Single-process sandbox API. Only the reverse proxy is public."""

import asyncio
import hashlib
import json
import os
import re
import secrets
import sqlite3
import subprocess
import time
from collections import deque
from contextlib import closing
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, Field
from quotes.extract import Quote

ROOT = Path(__file__).resolve().parents[1]
DB = os.environ.get("STATE_DIRECTORY", str(ROOT / "demo")) + "/fleet.sqlite3"
MODEL = os.environ.get("MODEL_URL", "http://127.0.0.1:19301")
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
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
traffic = deque(maxlen=600)
lock = asyncio.Lock()
with closing(sqlite3.connect(DB)) as db:
    db.execute(
        "CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, updated INTEGER, body TEXT)"
    )


def session(request: Request, expensive=False):
    bearer = request.headers.get("authorization", "")
    if not re.fullmatch(r"Bearer [0-9a-f]{64}", bearer):
        raise HTTPException(401, "Session required")
    now = time.monotonic()
    ip = request.client.host
    if sum(t > now - 60 and addr == ip for t, addr, _ in traffic) >= 60:
        raise HTTPException(429, "Wait a minute and try again.")
    if expensive:
        if (
            lock.locked()
            or sum(t > now - 60 and heavy and addr == ip for t, addr, heavy in traffic)
            >= 6
        ):
            raise HTTPException(429, "The agent is busy. Retry shortly.")
        free = int(
            Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0]
        )
        if free < 850000:
            raise HTTPException(503, "Analysis paused while server resources are low.")
    traffic.append((now, ip, expensive))
    key = hashlib.sha256(bearer.encode()).hexdigest()
    with closing(sqlite3.connect(DB)) as db:
        row = db.execute(
            "SELECT body FROM sessions WHERE key=? AND updated>?",
            (key, time.time() - 86400),
        ).fetchone()
    return key, json.loads(row[0]) if row else {}


def save(key, state):
    with closing(sqlite3.connect(DB)) as db, db:
        db.execute("DELETE FROM sessions WHERE updated<?", (time.time() - 86400,))
        db.execute(
            "INSERT OR REPLACE INTO sessions VALUES (?,?,?)",
            (key, int(time.time()), json.dumps(state)),
        )
        db.execute(
            "DELETE FROM sessions WHERE key IN (SELECT key FROM sessions ORDER BY updated DESC LIMIT -1 OFFSET 2000)"
        )
    return state


@app.get("/health")
async def health():
    async with httpx.AsyncClient(timeout=4) as client:
        response = await client.get(MODEL + "/health")
        response.raise_for_status()
    return {"service": "fleet", "ready": True}


async def infer(prompt, grammar, limit):
    body = {
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0,
        "max_tokens": limit,
        "grammar": grammar,
    }
    try:
        async with httpx.AsyncClient(timeout=65) as client:
            response = await client.post(MODEL + "/v1/chat/completions", json=body)
            response.raise_for_status()
            raw = response.json()
            answer = raw["choices"][0]["message"]["content"].strip()
            if (
                not answer
                or raw["choices"][0]["finish_reason"] == "length"
                and limit > 2
            ):
                raise ValueError()
            return answer, raw["usage"]["completion_tokens"], raw["model"]
    except (httpx.HTTPError, ValueError, KeyError, IndexError) as exc:
        raise HTTPException(
            503, "Analysis unavailable. Your previous step is safe. Retry shortly."
        ) from exc


async def investigate(question, tools):
    # The model can only select a read-only tool. No file names or user text enter the prompt.
    started = time.monotonic()
    menu = " ".join(f"{letter}: {entry[0]}" for letter, entry in tools.items())
    choice, count, model = await infer(
        f"{question} Pick one check. {menu}", 'root ::= "A" | "B"', 2
    )
    if choice not in tools:
        raise HTTPException(503, "No valid tool selected.")
    name, run = tools[choice]
    evidence = run()
    advice, tokens, _ = await infer(
        f"{question} {evidence} Give the operator one concrete next check in ten words. No numbers.",
        r'root ::= [A-Z] [a-zA-Z ,\-]{2,94} "."',
        40,
    )
    return {
        "tool": name,
        "finding": evidence,
        "advice": advice,
        "model": model,
        "tokens": count + tokens,
        "seconds": round(time.monotonic() - started, 1),
    }


class Bid(Quote):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    warehouse: str = Field(min_length=1, max_length=100)
    stock: int = Field(ge=0, lt=150)
    days: int = Field(ge=1, le=10)
    budget: int = Field(gt=0, le=10000000000)
    quotes: list[Bid] = Field(min_length=1, max_length=50)


def evaluate(inputs):
    output = subprocess.run(
        ["node", "--experimental-strip-types", "demo/evaluate.mjs"],
        cwd=ROOT,
        input=json.dumps(inputs),
        capture_output=True,
        check=True,
        text=True,
        timeout=8,
    )
    return json.loads(output.stdout)


@app.post("/review")
async def review(request: Request, data: Review):
    key, _ = session(request, True)
    async with lock:
        bids = await asyncio.to_thread(evaluate, data.model_dump())
        eligible = [q for q in bids if q["reason"] == "Eligible"]
        if not eligible:
            raise HTTPException(
                409, "No eligible supplier. Check budget, lead time and stock."
            )
        winner = eligible[0]
        qty = 150 - data.stock
        total = winner["total"]
        slack = data.days - winner["days"]
        spare = data.budget - total
        alternative = bids[0]

        def price_check():
            if alternative["total"] < total:
                return f"Cheapest bid fails a rule ({alternative['reason']}). Premium EUR {(total - alternative['total']) / 100:.2f}."
            return f"Lowest delivered cost fits the budget with EUR {spare / 100:.2f} left."

        def time_check():
            faster = [q for q in eligible if q["days"] < winner["days"]]
            if faster:
                return f"Faster eligible delivery costs EUR {(faster[0]['total'] - total) / 100:.2f} more."
            return f"Fastest eligible delivery leaves {slack}d before the deadline."

        report = await investigate(
            f"Delivery buffer {slack} days. Budget spare {round(100 * spare / data.budget)} percent.",
            {
                "A": ("Compare delivered cost", price_check),
                "B": ("Check delivery alternatives", time_check),
            },
        )
    po = {
        "id": secrets.token_hex(12),
        "warehouse": data.warehouse,
        "sku": "BRK-42",
        "quantity": qty,
        "supplier": winner["supplier"],
        "unitCents": winner["unit"],
        "shippingCents": winner["shipping"],
        "totalCents": total,
        "currency": "EUR",
        "leadDays": winner["days"],
        "maxDays": data.days,
        "budgetCents": data.budget,
        "status": "review",
        "agent": report,
    }
    return save(key, po)


@app.post("/approve/{order_id}")
async def approve(request: Request, order_id: str):
    key, po = session(request)
    if po.get("id") != order_id:
        raise HTTPException(409, "Order expired or replaced. Review again.")
    if po["status"] == "review":
        po.update(status="approved sandbox", approvedAt=int(time.time()))
        save(key, po)
    return po
