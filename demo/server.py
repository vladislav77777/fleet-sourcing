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
from demo.agents import Agent, Team, stream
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


async def decide(prompt, options):
    grammar = "root ::= " + " | ".join(json.dumps(k) for k in options)
    key, tokens, model = await infer(prompt, grammar, 2)
    if key not in options:
        raise HTTPException(503, "Invalid agent decision. Retry.")
    return key, tokens, model


CATALOG = json.loads(
    (ROOT / "apps/storefront/src/app/sourcing/catalog.json").read_text()
)
HISTORY = {q["supplier"]: q["onTime"] for q in CATALOG}


def describe(q):
    history = HISTORY.get(q["supplier"])
    rating = f"{history}% on time" if history is not None else "no history"
    return f"EUR {q['total'] / 100:.2f}, {q['days']} days, {rating}"


logistics = Agent("Logistics", "Propose a supplier for delivery or stock coverage.")
risk = Agent("Supplier risk", "Challenge Logistics using a second sourcing criterion.")
buyer = Agent("Buyer", "Choose a bid for this buyer using both reports.")


async def source(eligible, data, emit=lambda event: None):
    started = time.monotonic()
    baseline = eligible[0]
    pool = [
        q
        for q in eligible
        if q["total"] * 100 <= baseline["total"] * (100 + data.premium)
    ]
    team = Team(decide, emit)

    def lookup(candidates, metric):
        bid = min(candidates, key=metric)
        return bid, f"{bid['supplier']} · {describe(bid)}, stock {bid['capacity']}"

    def speed(q):
        return q["days"], q["total"]

    def reserve(q):
        return -q["capacity"], q["total"]

    def reliability(q):
        return -HISTORY.get(q["supplier"], -1), q["total"]

    team.send(
        "Budget rules",
        "Logistics",
        "Lowest eligible cost",
        baseline["supplier"] + " · " + describe(baseline),
    )
    key, proposal = await logistics.run(
        team,
        "Supplier risk",
        f"Request: {data.brief}. Baseline: {describe(baseline)}.",
        {
            "A": ("Fastest delivery", lambda: lookup(pool, speed)),
            "B": ("Largest stock reserve", lambda: lookup(pool, reserve)),
        },
    )
    alternatives = [q for q in pool if q["supplier"] != proposal["supplier"]]
    candidates = alternatives or pool
    second = ("Stock reserve", reserve) if key == "A" else ("Delivery time", speed)
    prefix = "Alternative" if alternatives else "Verify"
    _, counter = await risk.run(
        team,
        "Buyer" if data.priority == "balanced" else "Priority rules",
        f"Logistics proposes {describe(proposal)}, stock {proposal['capacity']}. Request: {data.brief}.",
        {
            "A": (prefix + " · " + second[0], lambda: lookup(candidates, second[1])),
            "B": (
                prefix + " · On-time record",
                lambda: lookup(candidates, reliability),
            ),
        },
    )
    shortlist = [baseline]
    for bid in (proposal, counter):
        if bid not in shortlist:
            shortlist.append(bid)
    # Explicit constraints are binding. Ties use delivered cost and then lead time.
    metrics = {
        "cost": lambda q: q["total"],
        "speed": lambda q: q["days"],
        "history": lambda q: -HISTORY.get(q["supplier"], -1),
    }
    if data.priority in metrics:
        metric = metrics[data.priority]
        best = min(map(metric, pool))
        if data.priority == "history" and best == 1:
            raise HTTPException(409, "No delivery history available. Change priority.")
        finalists = [q for q in pool if metric(q) == best]
        shortlist = [min(finalists, key=lambda q: (q["total"], q["days"]))]
        team.send(
            "Priority rules",
            "Operator",
            "Required priority",
            f"{data.priority} · {len(finalists)} eligible · lowest cost wins ties",
        )
    if len(shortlist) > 1:
        choices = {
            chr(65 + i): (
                ("Logistics " if q == proposal else "Risk " if q == counter else "")
                + describe(q)
                + f", stock {q['capacity']}",
                lambda bid=q: (bid, bid["supplier"] + " · " + describe(bid)),
            )
            for i, q in enumerate(shortlist)
        }
        _, winner = await buyer.run(
            team,
            "Operator",
            f"Request: {data.brief}. A is cheapest. Compare the team proposals.",
            choices,
            label="Select supplier",
        )
        decision = "Agent selection"
    else:
        winner = shortlist[0]
        decision = "Policy selection"
        team.send(
            "Order rules",
            "Operator",
            decision,
            winner["supplier"] + " · " + describe(winner),
        )
    premium = (winner["total"] - baseline["total"]) / 100
    delta = baseline["days"] - winner["days"]
    comparison = (
        f"EUR {premium:.2f} above lowest cost" if premium else "Lowest eligible cost"
    )
    if delta:
        comparison += f", {abs(delta)} day{'s' if abs(delta) != 1 else ''} {'earlier' if delta > 0 else 'later'}"
    return winner, {
        "tool": decision,
        "finding": winner["supplier"] + " · " + describe(winner),
        "advice": comparison + ".",
        "steps": team.steps,
        "eligible": len(eligible),
        "withinLimit": len(pool),
        "brief": data.brief,
        "premium": data.premium,
        "model": team.model,
        "tokens": team.tokens,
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
    priority: str = Field(default="balanced", pattern="^(cost|history|speed|balanced)$")
    brief: str = Field(default="Choose the lowest price", min_length=1, max_length=160)
    premium: int = Field(default=0, ge=0, le=50)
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
    if "text/event-stream" in request.headers.get("accept", ""):
        return stream(lambda emit: process_review(request, data, emit))
    return await process_review(request, data, lambda event: None)


async def process_review(request, data, emit):
    key, _ = session(request, True)
    async with lock:
        bids = await asyncio.to_thread(evaluate, data.model_dump())
        eligible = [q for q in bids if q["reason"] == "Eligible"]
        if not eligible:
            raise HTTPException(
                409, "No eligible supplier. Check budget, lead time and stock."
            )
        winner, report = await source(eligible, data, emit)
        qty = 150 - data.stock
        total = winner["total"]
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
