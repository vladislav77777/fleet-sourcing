import test from "node:test";
import assert from "node:assert/strict";
import { rank } from "../apps/storefront/src/app/sourcing/policy.ts";
const a = { supplier: "A", unit: 110, shipping: 10, capacity: 10, days: 2 };
const b = { ...a, supplier: "B", days: 1, unit: 130 };
test("cost includes freight and respects inclusive limits", () => {
  assert.equal(rank([b, a], 10, 2, 1110)[0].reason, "Eligible");
  assert.equal(rank([a], 10, 2, 1109)[0].reason, "Over budget");
  assert.equal(rank([a], 11, 2, 5000)[0].reason, "Low stock");
  assert.equal(rank([a], 10, 1, 5000)[0].reason, "Too late");
  assert.deepEqual(rank([{ ...a, unit: -1 }], 10, 2, 5000), []);
});
test("earlier delivery wins equal price", () =>
  assert.equal(
    rank([a, { ...b, unit: a.unit }], 10, 2, 5000)[0].supplier,
    "B",
  ));
