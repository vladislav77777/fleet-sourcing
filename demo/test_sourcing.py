import asyncio
import unittest
from unittest.mock import patch, AsyncMock
import httpx
from pydantic import ValidationError
from demo import agents, worker
from demo.planning import CATALOG, Review, allocations, finalists
from demo.workflow import ROLES


class SourcingTests(unittest.TestCase):
    def setUp(self):
        self.data = Review(
            warehouse="Berlin",
            stock=32,
            days=5,
            budget=480000,
            brief="Balance cost and speed",
            premium=15,
            quotes=[{k: v for k, v in q.items() if k != "onTime"} for q in CATALOG],
        )

    def test_strict_priorities(self):
        plans = allocations(self.data)
        for priority, metric in [
            ("speed", lambda p: p["leadDays"]),
            ("cost", lambda p: p["totalCents"]),
            ("history", lambda p: -p["history"]),
        ]:
            self.data.priority = priority
            self.assertEqual(
                finalists(self.data, plans, "A", "B"), [min(plans, key=metric)]
            )

    def test_premium_protects_the_order(self):
        self.data.premium = 0
        plans = allocations(self.data)
        self.assertTrue(plans)
        self.assertEqual(len({p["totalCents"] for p in plans}), 1)

    def test_split_includes_freight_and_has_enough_stock(self):
        self.data.quotes = self.data.quotes[1:3]
        for q in self.data.quotes:
            q.capacity = 70
        plans = allocations(self.data)
        self.assertEqual(len(plans), 1)
        self.assertEqual([x["quantity"] for x in plans[0]["lines"]], [70, 48])
        self.assertEqual(plans[0]["totalCents"], 70 * 3520 + 6500 + 48 * 3990)
        self.data.budget = plans[0]["totalCents"] - 1
        self.assertEqual(allocations(self.data), [])

    def test_exclude_withdrawn_supplier(self):
        bad = allocations(self.data)[0]["lines"][0]["supplier"]
        replacements = allocations(self.data, bad)
        self.assertTrue(replacements)
        self.assertFalse(
            any(l["supplier"] == bad for p in replacements for l in p["lines"])
        )

    def test_reject_duplicate_and_untyped(self):
        for entry in [
            self.data.quotes[0].model_dump(),
            dict(self.data.quotes[0].model_dump(), unit="123"),
        ]:
            with self.assertRaises(ValidationError):
                Review.model_validate(
                    dict(
                        self.data.model_dump(),
                        quotes=[self.data.quotes[0].model_dump(), entry],
                    )
                )

    def test_invalid_tool_is_rejected(self):
        response = httpx.Response(
            200,
            request=httpx.Request("POST", "http://test"),
            json={"model": "demo", "choices": [{"message": {"content": "C"}}]},
        )
        with patch.object(agents, "check_capacity"), patch(
            "httpx.AsyncClient.post", new=AsyncMock(return_value=response)
        ), self.assertRaises(ValueError):
            asyncio.run(agents.choose("Budget", "context", {"A": "Check headroom"}))

    def test_team_delivers_evidence_before_choice(self):
        async def simulate(letter):
            ctx = dict(request=self.data.model_dump(), results={}, excluded="")

            async def answer(*args, **kwargs):
                key = letter if len(ctx["results"]) == 5 else "A"
                return httpx.Response(
                    200,
                    request=httpx.Request("POST", "http://test"),
                    json={"model": "test", "choices": [{"message": {"content": key}}]},
                )

            with patch.object(agents, "check_capacity"), patch(
                "httpx.AsyncClient.post", side_effect=answer
            ) as infer, patch.object(worker.storage, "current_stock", return_value=32):
                for role in ROLES:
                    ctx["results"][role] = await worker.assess(role, ctx)
                for i, role in enumerate(ROLES[:-1]):
                    self.assertIn(
                        ctx["results"][role]["finding"],
                        infer.call_args_list[i + 1].kwargs["json"]["messages"][0][
                            "content"
                        ],
                    )
            return ctx["results"][ROLES[-1]]["proposal"]

        a, b = asyncio.run(simulate("A")), asyncio.run(simulate("B"))
        self.assertNotEqual(a["lines"], b["lines"])
        self.assertEqual(a["selection"], "Agent")

    def test_capacity_gate(self):
        with patch.object(agents.Path, "exists", return_value=True), patch.object(
            agents.Path, "read_text", return_value="MemAvailable: 600000 kB"
        ), patch.object(
            agents, "cpu_sample", side_effect=[(0, 0), (100, 80)]
        ), patch.object(
            agents.asyncio, "sleep"
        ), self.assertRaises(
            RuntimeError
        ):
            asyncio.run(agents.check_capacity())
