"""Money is integer cents. The model may only choose a pre-validated allocation."""
import json
from pathlib import Path
from itertools import combinations
from pydantic import BaseModel, ConfigDict, Field, model_validator
from typing import Literal
from quotes.extract import Quote

CATALOG = json.loads(
    (
        Path(__file__).parents[1] / "apps/storefront/src/app/sourcing/catalog.json"
    ).read_text()
)
HISTORY = {x["supplier"]: x["onTime"] for x in CATALOG}


class Bid(Quote):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)
    warehouse: str = Field(min_length=1, max_length=100)
    stock: int = Field(ge=0, lt=150)
    days: int = Field(ge=1, le=10)
    budget: int = Field(gt=0, le=10000000000)
    priority: Literal["cost", "speed", "history", "balanced"] = "balanced"
    brief: str = Field(min_length=1, max_length=160)
    premium: int = Field(default=15, ge=0, le=50)
    quotes: list[Bid] = Field(min_length=1, max_length=50)
    drill: bool = False

    @model_validator(mode="after")
    def unique(self):
        if len({q.supplier.casefold() for q in self.quotes}) != len(self.quotes):
            raise ValueError("Duplicate suppliers")
        return self


def allocations(data, excluded=None):
    """For each pair the cheapest feasible endpoint dominates all interior splits
    on cost, delivery and weakest delivery record."""
    qty = 150 - data.stock
    pool = [
        q
        for q in data.quotes
        if q.supplier != excluded and q.days <= data.days and q.capacity
    ]
    plans = []

    def add(parts):
        total = sum(q.unit * n + q.shipping for q, n in parts)
        if total > data.budget:
            return
        plans.append(
            dict(
                lines=[
                    dict(
                        supplier=q.supplier,
                        quantity=n,
                        unitCents=q.unit,
                        shippingCents=q.shipping,
                        leadDays=q.days,
                        totalCents=q.unit * n + q.shipping,
                    )
                    for q, n in parts
                ],
                totalCents=total,
                leadDays=max(q.days for q, _ in parts),
                history=min(HISTORY.get(q.supplier, -1) for q, _ in parts),
            )
        )

    for q in pool:
        if q.capacity >= qty:
            add([(q, qty)])
    for a, b in combinations(sorted(pool, key=lambda q: q.unit), 2):
        n = min(a.capacity, qty - 1)
        if n > 0 and qty - n <= b.capacity:
            add([(a, n), (b, qty - n)])
    plans.sort(key=lambda x: (x["totalCents"], x["leadDays"], len(x["lines"])))
    if not plans:
        return []
    limit = plans[0]["totalCents"] * (100 + data.premium)
    return [p for p in plans if p["totalCents"] * 100 <= limit]


def finalists(data, plans, risk, optimization):
    if not plans:
        return []
    fastest = min(plans, key=lambda p: p["leadDays"])
    reliable = max(plans, key=lambda p: p["history"])
    if data.priority == "cost":
        return [plans[0]]
    if data.priority == "speed":
        return [fastest]
    if data.priority == "history":
        return [reliable] if reliable["history"] >= 0 else []
    split = next((x for x in plans if len(x["lines"]) > 1), None)
    result = []
    for p in [
        plans[0],
        fastest if optimization == "A" else split or fastest,
        reliable if risk == "A" else split or reliable,
    ]:
        if p not in result:
            result.append(p)
    return result


def describe(p):
    suppliers = " + ".join(
        f"{line['quantity']} × {line['supplier']}" for line in p["lines"]
    )
    rate = str(p["history"]) + "%" if p["history"] >= 0 else "unknown"
    return f"{suppliers} · EUR {p['totalCents']/100:.2f} · {p['leadDays']}d · on time {rate}"
