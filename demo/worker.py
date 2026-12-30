import asyncio
import time
from psycopg.types.json import Jsonb
from temporalio import activity
from temporalio.worker import Worker
from temporalio.exceptions import ApplicationError
from demo import agents, storage
from demo.planning import Review, allocations, describe, finalists
from demo.workflow import Procurement, QUEUE, ROLES

# Synthetic kit consumption over the last seven operating days.
USAGE = [7, 8, 7, 10, 9, 11, 10]


async def assess(role, ctx):
    data = Review.model_validate(ctx["request"])
    results = ctx["results"]
    qty = 150 - data.stock
    plans = allocations(data, ctx["excluded"])
    if not plans:
        return dict(
            tool="Feasibility",
            finding="No feasible plan. Adjust the deadline, capacity or budget.",
            block=True,
        )
    base = plans[0]
    prior = results[ROLES[ROLES.index(role) - 1]]["finding"] if results else ""
    context = f"{data.brief} {prior}"
    if ctx["excluded"]:
        context += " Withdrawn vendor excluded."
    if role == "Procurement lead":
        context += f" Deadline {data.days}d."
    if role == "Inventory":
        if await storage.current_stock(data.warehouse) != data.stock:
            return dict(
                tool="Medusa",
                finding="Warehouse stock changed. Reload this request.",
                block=True,
            )
        options = {
            "A": "Estimate cover from the 7-day average",
            "B": "Check cover under peak demand",
        }
        context = f"Stock {data.stock}. Need {qty} within {data.days}d. Demand {USAGE}."
    elif role == "RFQ":
        options = {"A": "Check freight exposure", "B": "Check lead time compliance"}
        context += f" {len(data.quotes)} offers, {sum(q.days>data.days for q in data.quotes)} late."
    elif role == "Supplier risk":
        options = {
            "A": "Prefer proven on-time performance",
            "B": "Diversify across two vendors",
        }
        context += f" Cheapest: {describe(base)}. {sum(len(p['lines'])==2 for p in plans)} feasible splits."
    elif role == "Optimization":
        options = {
            "A": "Minimize delivery time",
            "B": "Minimize cost across two vendors",
        }
        context += f" Fastest: {describe(min(plans,key=lambda p:p['leadDays']))}."
    else:
        choices = finalists(
            data, plans, results["Supplier risk"]["key"], results["Optimization"]["key"]
        )
        if not choices:
            return dict(
                block=True,
                tool="History",
                finding="No verified delivery history for this priority.",
            )
        if role == "Budget":
            options = {
                "A": "Calculate budget headroom",
                "B": "Measure the premium over lowest cost",
            }
            context += f" Lowest cost EUR {base['totalCents']/100:.2f}, premium limit {data.premium}%."
        else:
            options = {
                chr(
                    65 + i
                ): f"EUR {plan['totalCents']/100:.2f} {plan['leadDays']}d on-time {plan['history'] if plan['history']>=0 else 'unknown'}; vendors {len(plan['lines'])}"
                for i, plan in enumerate(choices)
            }
            if len(options) == 1:
                options = {
                    "A": "Recommend with a price comparison",
                    "B": "Recommend with a delivery comparison",
                }
                context += (
                    " Binding policy: " + data.priority + ". " + describe(choices[0])
                )
    started = time.monotonic()
    key, model = await agents.choose(role, context, options)
    a = key == "A"
    details = dict(
        key=key,
        model=model,
        tool=options[key],
        seconds=round(time.monotonic() - started, 1),
    )
    if role == "Inventory":
        rate = sum(USAGE) / len(USAGE) if a else max(USAGE)
        finding = f"Medusa · {data.stock} on hand, {qty} needed. {data.stock/rate:.1f} days of cover (sample demand)."
    elif role == "RFQ":
        finding = f"{len(data.quotes)} offers. " + (
            f"Lowest plan freight EUR {sum(l['shippingCents'] for l in base['lines'])/100:.2f}."
            if a
            else f"{sum(q.days>data.days for q in data.quotes)} miss the deadline."
        )
    elif role == "Supplier risk":
        alt = (
            max(plans, key=lambda p: p["history"])
            if a
            else next((p for p in plans if len(p["lines"]) > 1), base)
        )
        finding = ("Best record" if a else "Split check") + " · " + describe(alt)
    elif role == "Optimization":
        fastest = min(plans, key=lambda p: p["leadDays"])
        alt = fastest if a else next((p for p in plans if len(p["lines"]) > 1), fastest)
        finding = f"{len(plans)} feasible allocations. " + describe(alt)
    elif role == "Budget":
        high = max(p["totalCents"] for p in choices)
        finding = f"All {len(choices)} finalists pass. " + (
            f"At least EUR {(data.budget-high)/100:.2f} left."
            if a
            else f"Maximum uplift EUR {(high-base['totalCents'])/100:.2f}."
        )
    else:
        chosen = choices[0] if len(choices) == 1 else choices[ord(key) - 65]
        rules = len(choices) == 1
        details["proposal"] = dict(
            **chosen,
            selection="Policy" if rules else "Agent",
            alternatives=choices,
            baseline=base["totalCents"],
        )
        finding = describe(chosen)
        if rules:
            finding += f" · {data.priority} policy. " + (
                f"EUR {(chosen['totalCents']-base['totalCents'])/100:.2f} above minimum."
                if a
                else f"{data.days-chosen['leadDays']} days before deadline."
            )
    return dict(**details, finding=finding)


def make(role):
    @activity.defn(name="fleet." + role.replace(" ", ""))
    async def execute(ctx: dict) -> dict:
        return dict(await assess(role, ctx), attempt=activity.info().attempt)

    return execute


@activity.defn(name="fleet.Confirm")
async def confirm(ctx: dict) -> dict:
    data = Review.model_validate(ctx["request"])
    plan = ctx["plan"]
    if data.drill and not ctx["excluded"]:
        return {"cancelled": plan["lines"][0]["supplier"]}
    if not any(
        p["lines"] == plan["lines"] and p["totalCents"] == plan["totalCents"]
        for p in allocations(data, ctx["excluded"])
    ):
        raise ApplicationError("Invalid allocation", non_retryable=True)
    if await storage.current_stock(data.warehouse) != data.stock:
        raise ApplicationError("Warehouse changed", non_retryable=True)
    async with await storage.connect() as db:
        await db.execute(
            "INSERT INTO fleet_orders(workflow_id,receipt) VALUES(%s,%s) ON CONFLICT DO NOTHING",
            (ctx["id"], Jsonb(ctx)),
        )
    return {"order": "PO-" + ctx["id"][-12:].upper()}


async def main():
    await storage.initialize()
    worker = Worker(
        await storage.temporal(),
        task_queue=QUEUE,
        workflows=[Procurement],
        activities=[make(r) for r in ROLES] + [confirm],
        max_cached_workflows=8,
        max_concurrent_activities=1,
        max_concurrent_workflow_tasks=3,
        max_concurrent_activity_task_polls=1,
        max_concurrent_workflow_task_polls=2,
    )
    await worker.run()


if __name__ == "__main__":
    asyncio.run(main())
