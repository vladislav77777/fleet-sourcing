import asyncio
import os
import tempfile
import unittest
from unittest.mock import patch

with (
    tempfile.TemporaryDirectory() as state,
    patch.dict(os.environ, STATE_DIRECTORY=state),
):
    from demo import server


class SourcingTests(unittest.TestCase):
    def setUp(self):
        self.data = server.Review(
            warehouse="Berlin",
            stock=32,
            days=5,
            budget=480000,
            premium=15,
            quotes=[
                {k: v for k, v in q.items() if k != "onTime"} for q in server.CATALOG
            ],
        )
        self.bids = [
            q
            for q in server.evaluate(self.data.model_dump())
            if q["reason"] == "Eligible"
        ]

    def choose(self, priority, decision="B"):
        self.data.priority = priority
        with patch.object(
            server,
            "infer",
            side_effect=[("A", 1, "test"), ("B", 1, "test"), (decision, 1, "test")],
        ):
            return asyncio.run(server.source(self.bids, self.data))

    def test_strict_priorities(self):
        self.assertEqual(len(self.bids), 6)
        for priority, supplier in [
            ("speed", "Orbit Supply"),
            ("history", "Meuse Components"),
            ("cost", "Axle Works"),
        ]:
            with self.subTest(priority=priority):
                winner, report = self.choose(priority)
                self.assertEqual(winner["supplier"], supplier)
                self.assertEqual(report["tool"], "Policy selection")

    def test_agent_has_a_real_choice(self):
        self.assertNotEqual(
            self.choose("balanced", "A")[0], self.choose("balanced", "B")[0]
        )

    def test_premium_protects_the_order(self):
        self.data.premium = 0
        self.assertEqual(self.choose("speed")[0], self.bids[0])

    def test_invalid_tool_is_rejected(self):
        with self.assertRaises(server.HTTPException):
            self.choose("balanced", "Z")

    def test_team_delivers_evidence_before_choice(self):
        events = []
        with patch.object(
            server,
            "infer",
            side_effect=[("A", 1, "test"), ("B", 1, "test"), ("C", 1, "test")],
        ) as infer:
            winner, report = asyncio.run(
                server.source(self.bids, self.data, events.append)
            )
        self.assertEqual(
            [e["active"] for e in events if "active" in e],
            ["Logistics", "Supplier risk", "Buyer"],
        )
        self.assertEqual([e["step"] for e in events if "step" in e], report["steps"])
        self.assertIn("4708.20", infer.call_args_list[1].args[0])
        self.assertIn("4391.80", infer.call_args_list[2].args[0])
        self.assertEqual(winner["supplier"], "Meuse Components")

    def test_risk_agent_checks_another_vendor(self):
        with patch.object(
            server,
            "infer",
            side_effect=[("A", 1, "test"), ("A", 1, "test"), ("A", 1, "test")],
        ):
            _, report = asyncio.run(server.source(self.bids, self.data))
        self.assertIn("Orbit Supply", report["steps"][1]["finding"])
        self.assertNotIn("Orbit Supply", report["steps"][2]["finding"])
