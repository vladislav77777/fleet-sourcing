"""Only deterministic state transitions here. One workflow per request."""
from datetime import timedelta
from temporalio import workflow
from temporalio.common import RetryPolicy
from temporalio.exceptions import ActivityError, ApplicationError

QUEUE = "fleet-sourcing-v1"
ROLES = (
    "Inventory",
    "RFQ",
    "Supplier risk",
    "Optimization",
    "Budget",
    "Procurement lead",
)


@workflow.defn
class Procurement:
    @workflow.init
    def __init__(self, data: dict):
        self.state = dict(
            run=workflow.info().run_id,
            id=workflow.info().workflow_id,
            request=data,
            status="running",
            version=0,
            steps=[],
            active="",
            proposal=None,
            original=None,
            excluded="",
            error="",
        )
        self.action = ""

    @workflow.query
    def snapshot(self) -> dict:
        return self.state

    @workflow.update
    def command(self, cmd: dict) -> dict:
        s = self.state
        allowed = {
            "review": ["approve", "withdraw"],
            "blocked": ["withdraw"],
            "error": ["retry", "withdraw"],
        }
        if cmd["version"] != s["version"] or cmd["action"] not in allowed.get(
            s["status"], []
        ):
            raise ApplicationError("Stale decision", non_retryable=True)
        self.action = cmd["action"]
        s.update(version=s["version"] + 1, status="running", error="")
        self.log("Operator", self.action, "Request #" + str(s["version"]))
        return s

    def log(self, role, tool, finding, **details):
        self.state["steps"].append(
            dict(
                sender=role,
                tool=tool,
                finding=finding,
                time=workflow.now().isoformat(),
                **details
            )
        )

    async def task(self, name, params):
        s = self.state
        s["active"] = name
        while True:
            try:
                result = await workflow.execute_activity(
                    "fleet." + name.replace(" ", ""),
                    params,
                    start_to_close_timeout=timedelta(seconds=85),
                    schedule_to_close_timeout=timedelta(minutes=8),
                    retry_policy=RetryPolicy(
                        initial_interval=timedelta(seconds=6), maximum_attempts=3
                    ),
                )
                s["active"] = ""
                return result
            except ActivityError:
                s.update(
                    status="error",
                    error=name + " unavailable. Completed checks are saved.",
                    version=s["version"] + 1,
                )
                await workflow.wait_condition(lambda: self.action != "")
                action, self.action = self.action, ""
                if action == "withdraw":
                    return None

    @workflow.run
    async def run(self, data: dict) -> dict:
        s = self.state
        ctx = dict(request=data, results={}, excluded="")
        while True:
            for role in ROLES:
                if role in ctx["results"]:
                    continue
                result = await self.task(role, ctx)
                if result is None:
                    break
                self.log(role, **result)
                ctx["results"][role] = result
                if result.get("block"):
                    s.update(
                        status="blocked",
                        error=result["finding"],
                        version=s["version"] + 1,
                    )
                    await workflow.wait_condition(lambda: self.action != "")
                    break
            else:
                s.update(
                    proposal=result["proposal"],
                    status="review",
                    version=s["version"] + 1,
                )
                await workflow.wait_condition(lambda: self.action != "")
                action, self.action = self.action, ""
                if action == "approve":
                    outcome = await self.task(
                        "Confirm",
                        dict(
                            id=s["id"],
                            run=s["run"],
                            request=data,
                            plan=s["proposal"],
                            excluded=s["excluded"],
                            steps=s["steps"],
                        ),
                    )
                    if outcome and outcome.get("cancelled"):
                        rejected = outcome["cancelled"]
                        self.log(
                            "Supplier",
                            "Stock withdrawn (demo)",
                            rejected + " cannot fulfil the order. Reopening sourcing.",
                        )
                        s.update(
                            original=s["proposal"], proposal=None, excluded=rejected
                        )
                        ctx = dict(
                            request=data,
                            excluded=rejected,
                            results={r: ctx["results"][r] for r in ROLES[:2]},
                        )
                        continue
                    if outcome:
                        self.log("Order service", "Committed once", outcome["order"])
                        s.update(
                            status="approved",
                            order=outcome["order"],
                            version=s["version"] + 1,
                        )
                        return s
            s.update(status="withdrawn", version=s["version"] + 1)
            return s
