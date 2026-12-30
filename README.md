# ![Fleet Sourcing — parts procurement and order review](docs/figures/cover.svg)

**[Open the buying desk](https://vladislav77777.github.io/fleet-sourcing/)** · [Watch Temporal recovery (51s)](https://vladislav77777.github.io/fleet-sourcing/video.html) · [Architecture](#architecture) · [Run locally](#run-locally)

Berlin has 32 brake kits on the shelf and needs 150 by the next maintenance window. **What happens if the supplier backs out after approval?**

Six agents compare [50 supplier quotes](apps/storefront/src/app/sourcing/catalog.json) against stock, budget and delivery constraints. If a supplier withdraws, the buyer gets a revised allocation to approve.

[![Play Fleet Sourcing demo · Replanning after a supplier withdrawal (51 seconds)](docs/video-cover.png)](https://vladislav77777.github.io/fleet-sourcing/video.html)

[Jump to the withdrawal at 0:26](https://vladislav77777.github.io/fleet-sourcing/video.html?t=26). Temporal keeps the inventory and RFQ checks, then resumes at Supplier risk. Follow run `01a2c930` through the second approval. [Try the scenario](#supplier-withdrawal).

[Download MP4](https://vladislav77777.github.io/fleet-sourcing/walkthrough.mp4?v=withdrawal1) · [Full screenshot](preview.png)

## The price of a deadline

Keep Berlin selected and open **Price curve**. Move the deadline from **day 5** to **day 8**. Rhein Parts becomes eligible and the lowest delivered cost drops by **€381.60**.

![Berlin, 118 kits. The cheapest eligible quote falls from €4,615.08 at two days to €4,218.60 at five days and €3,837 at eight days.](docs/figures/example.svg)

The chart tracks the cheapest eligible bid at the €4,800 sample budget. Each step marks the arrival of a cheaper offer. Switch to **Hamburg** and Axle Works drops out. The depot needs 142 kits, two more than the supplier has in stock.

<details>
<summary><strong>Check the Berlin arithmetic</strong></summary>

The price curve compares individual bids. The worker also considers two-supplier allocations. Delivered cost equals 118 × unit price plus flat freight. Here are three bids for Berlin.

| Supplier | Price per kit | Freight | Delivered cost for 118 kits | Lead time |
| --- | ---: | ---: | ---: | ---: |
| Orbit Supply | €39.90 | €0 | €4,708.20 | 2 days |
| Axle Works | €35.20 | €65 | €4,218.60 | 4 days |
| Rhein Parts | €31.50 | €120 | €3,837.00 | 8 days |

Set the budget to €4,000. The five-day order is blocked, but the eight-day order still works. The chart keeps over-budget prices visible so you can see the gap.

</details>

## Supplier withdrawal

1. Open [Fleet Sourcing](https://vladislav77777.github.io/fleet-sourcing/), keep **Recovery demo** enabled and click **Run review**. The first six checks can take a few minutes on the shared model. Reloading the tab reconnects to the same run.
2. Open **Team** and select an agent to inspect its evidence. Compare the proposed allocation with the alternatives and click **Approve order**.
3. The first supplier in the allocation now withdraws. This is a deliberate sandbox event. Temporal keeps the first two checks and runs risk, optimization, budget and final review again without that supplier.
4. Inspect the change in price and lead time. **Approve revised order** writes a single sandbox purchase order to PostgreSQL. **Download PO** exports the request, both proposals and decision history. When no replacement meets the limits, edit the request instead.

With recovery disabled, the first approval confirms the sandbox order. No real supplier is contacted and no shared warehouse stock is changed.

## Architecture

![Fleet Sourcing from warehouse stock through agent review and operator approval](docs/figures/architecture.svg)

The [Next.js desk](apps/storefront/src/app/sourcing/page.tsx) calls [FastAPI](demo/server.py). A private [Medusa v2 Inventory service](demo/inventory/service.cjs) reads stocked minus reserved units for eight locations. PostgreSQL holds Medusa inventory, the session index, receipts and Temporal history. The demo loads just the Inventory module from the Medusa stack. The [full starter](UPSTREAM.md) remains available separately.

| PydanticAI role | Decision inside the workflow |
| --- | --- |
| Inventory | Estimate stock cover using average or peak demand from a synthetic week. |
| RFQ | Check freight exposure or count offers that miss the deadline. |
| Supplier risk | Compare delivery history or look for a second supplier. |
| Optimization | Propose the fastest plan or the cheapest split. |
| Budget | Measure headroom or the premium over the lowest cost. |
| Procurement lead | Pick a finalist in Agent choice mode. With a binding priority or one candidate, choose which comparison to explain. |

The [agents](demo/agents.py) use a PydanticAI FunctionModel adapter to a shared llama.cpp endpoint. Grammar-constrained model output selects an option. [Python](demo/planning.py) computes quantities, freight and integer-cent totals, rejects infeasible bids and applies the premium cap. Each supplier charges freight once. A split is scored by its later arrival and the weaker delivery record. Unknown history cannot win a history-only search.

The [workflow](demo/workflow.py) persists steps and operator updates in Temporal. Activities retry up to three times. **Retry step** resumes an exhausted check. Approval requires the current version. A unique workflow ID protects [order insertion](demo/worker.py) during replay. Requests are accessible for 24 hours. Old session and receipt rows are pruned on new reviews.

## Import quotes

Use synthetic data only. Try the [Excel template](docs/offers.xlsx) or [PDF sample](docs/offers.pdf). The [browser parser](apps/storefront/src/app/sourcing/documents.ts) reads the first worksheet or a text PDF of up to eight pages. Use the header `Supplier | Unit EUR | Freight EUR | Days | Capacity`. Use one row per supplier and EUR amounts with up to two decimals. Scans and arbitrary layouts are unsupported.

Inspect the extracted rows before replacing the current bids. Only reviewed values and the buyer instructions go to the server. JSON imports use integer cents, like [the catalog](apps/storefront/src/app/sourcing/catalog.json). The optional [CLI extractor](quotes/extract.py) handles free text using a separately configured provider.

## Run locally

Use Node 22.23.4+, pnpm, Python 3.12+, PostgreSQL, a Temporal server with namespace `fleet` and a llama.cpp endpoint serving Qwen 2.5 Instruct. Set `DATABASE_URL` to a dedicated empty PostgreSQL database for this sandbox. Keep credentials outside the repository. The public deployment runs a single API process and a single activity slot under CPU and memory limits.

```sh
python -m pip install -r demo/requirements.txt
cd demo/inventory
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
node service.cjs --init
node service.cjs
```

From the repository root, start the worker and API in separate terminals with the same database configuration. Temporal defaults to loopback port 7233. Set `TEMPORAL_ADDRESS`, `FLEET_NAMESPACE`, `INVENTORY_URL` and `MODEL_URL` as needed.

```sh
python -m demo.worker
python -m uvicorn demo.server:app --host 127.0.0.1 --port 19303
```

The published desk targets the hosted API. For local API development change the base URL in [desk.ts](apps/storefront/src/app/sourcing/desk.ts) to `http://127.0.0.1:19303/`. From `demo/`, run `pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts` and `pnpm --ignore-workspace run build`. Serve the exported `docs/` at `http://localhost:5173/fleet-sourcing/`.

```sh
python -m unittest demo.test_sourcing demo.test_workflow
node --experimental-strip-types --test demo/policy.test.mjs
```

The workflow test launches a local Temporal test server. It exercises worker replacement, rejection of stale approvals and retention of completed steps with deterministic model and inventory fixtures.

---

[Vladislav Grigorev](https://vladislav77777.github.io/) · [MIT license](LICENSE)
