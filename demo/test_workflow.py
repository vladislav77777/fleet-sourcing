"""Real Temporal history and retries, deterministic supplier and model fixtures."""
import asyncio
import unittest
import uuid
from unittest.mock import patch

from temporalio import activity
from temporalio.worker import Worker
from temporalio.testing import WorkflowEnvironment
from temporalio.client import WorkflowUpdateFailedError

from demo import worker
from demo.workflow import Procurement, ROLES
from demo.planning import CATALOG


class RecoveryTest(unittest.IsolatedAsyncioTestCase):
    async def test_replay_and_reapproval(self):
        queue = uuid.uuid4().hex
        async with await WorkflowEnvironment.start_local() as env:
            receipts = []

            @activity.defn(name="fleet.Confirm")
            async def confirm(ctx: dict) -> dict:
                if not ctx["excluded"]:
                    return {"cancelled": ctx["plan"]["lines"][0]["supplier"]}
                receipts.append(ctx["id"])
                return {"order": "PO-test"}

            def new_worker():
                return Worker(
                    env.client,
                    task_queue=queue,
                    workflows=[Procurement],
                    activities=[worker.make(r) for r in ROLES] + [confirm],
                )

            data = dict(
                warehouse="Berlin",
                stock=32,
                days=5,
                budget=480000,
                brief="Cost",
                drill=True,
                priority="cost",
                quotes=[{k: v for k, v in q.items() if k != "onTime"} for q in CATALOG],
            )

            async def wait_for(status, version):
                for _ in range(120):
                    state = await handle.query(Procurement.snapshot)
                    if state["status"] == status and state["version"] == version:
                        return state
                    await asyncio.sleep(0.2)
                self.fail(str(state["steps"][-1:]))

            with patch.object(
                worker.storage, "current_stock", return_value=32
            ), patch.object(
                worker.agents, "choose", return_value=("A", "test")
            ) as model:
                async with new_worker():
                    handle = await env.client.start_workflow(
                        Procurement.run, data, id=queue, task_queue=queue
                    )
                    initial = await wait_for("review", 1)
                    self.assertEqual(model.call_count, 6)
                async with new_worker():
                    await wait_for("review", 1)
                    first = dict(action="approve", version=1)
                    await handle.execute_update(Procurement.command, first)
                    revised = await wait_for("review", 3)
                    self.assertEqual(initial["run"], revised["run"])
                    self.assertEqual(initial["proposal"], revised["original"])
                    self.assertEqual(model.call_count, 10)
                    self.assertNotIn(
                        revised["excluded"],
                        [l["supplier"] for l in revised["proposal"]["lines"]],
                    )
                    self.assertEqual(receipts, [])
                    with self.assertRaises(WorkflowUpdateFailedError):
                        await handle.execute_update(Procurement.command, first)
                    await handle.execute_update(
                        Procurement.command, dict(action="approve", version=3)
                    )
                    self.assertEqual((await handle.result())["status"], "approved")
                    self.assertEqual(receipts, [queue])
