# ![Fleet Sourcing — parts procurement and order review](docs/figures/cover.svg)

**[Open the buying desk](https://vladislav77777.github.io/fleet-sourcing/)** · [Watch demo (28s)](https://vladislav77777.github.io/fleet-sourcing/video.html) · [Architecture](#architecture) · [Run locally](#run-locally)

Berlin has 32 brake kits on the shelf and needs 150 by the next maintenance window. **What would three extra days save?**

Compare the cost of each deadline, see which supplier the agents recommend and approve a draft order. Fleet Sourcing includes eight depots and [24 supplier quotes](apps/storefront/src/app/sourcing/catalog.json).

[![Play Fleet Sourcing demo · Choosing a supplier for 118 brake kits (28 seconds)](docs/video-cover.png)](https://vladislav77777.github.io/fleet-sourcing/video.html)

[Download MP4](https://vladislav77777.github.io/fleet-sourcing/walkthrough.mp4) · [Full screenshot](preview.png)

## The price of a deadline

Keep Berlin selected and open **Price curve**. Move the deadline from **day 5** to **day 8**. Rhein Parts becomes eligible and the lowest delivered cost drops by **€381.60**.

![Berlin, 118 kits. The cheapest eligible quote falls from €4,708.20 at two days to €4,218.60 at five days and €3,837 at eight days.](docs/figures/example.svg)

The chart tracks the cheapest eligible bid at the €4,800 sample budget. Each step marks the arrival of a cheaper offer. Switch to **Hamburg** and Axle Works drops out. The depot needs 142 kits, two more than the supplier has in stock.

<details>
<summary><strong>Check the Berlin arithmetic</strong></summary>

The desk assumes a single supplier will fill the order. Delivered cost equals 118 × unit price plus flat freight. Here are three bids for Berlin.

| Supplier | Price per kit | Freight | Delivered cost for 118 kits | Lead time |
| --- | ---: | ---: | ---: | ---: |
| Orbit Supply | €39.90 | €0 | €4,708.20 | 2 days |
| Axle Works | €35.20 | €65 | €4,218.60 | 4 days |
| Rhein Parts | €31.50 | €120 | €3,837.00 | 8 days |

Set the budget to €4,000. The five-day order is blocked, but the eight-day order still works. The chart keeps over-budget prices visible so you can see the gap.

</details>

## Architecture

The [React desk](apps/storefront/src/app/sourcing/page.tsx) recalculates bids as you move the deadline. **Run review** sends the request to [FastAPI](demo/server.py), where [Node.js](demo/evaluate.mjs) runs the same [TypeScript policy](apps/storefront/src/app/sourcing/policy.ts). The server enforces availability, deadline, budget and the maximum premium over the cheapest eligible bid.

![The API filters quotes, then Logistics proposes a bid and Supplier risk looks for an alternative. Buyer selects from a shortlist or fixed rules rank the permitted pool. The operator approves the order.](docs/figures/architecture.svg)

Open **Team** to follow the [live handoffs](demo/agents.py). **Logistics** proposes a supplier based on delivery time or stock. **Supplier risk** looks for a different vendor when possible. The final choice depends on the buying mode.

| Mode | Who picks the supplier? |
| --- | --- |
| **Agent choice** | **Buyer** considers the cheapest bid and the team's proposals. A single option goes straight to the order rules. |
| **Fastest**, **Most reliable** or **Lowest cost** | The policy ranks every permitted bid by the selected priority. Delivered cost breaks ties, followed by lead time. |

Try **Edit request** to compare the two paths. A free-text instruction guides the model. A fixed priority binds the selection. All three agents share one Qwen 2.5 1.5B model.

**Approve order** confirms the draft in SQLite using the order ID and the session that created it. The downloaded JSON includes the supplier, price and decision record. Repeating approval returns the same order.

> The public sandbox uses synthetic delivery histories. It sends no orders and reserves no stock. Use sample data only. The API keeps the latest order in each session for up to 24 hours after the last write, subject to capacity.

## Run locally

<details>
<summary><strong>Sandbox API and local inference</strong></summary>

Use Node 22.14+ on PATH and Python 3.12+. The service runs the TypeScript policy in a subprocess. Start llama.cpp with a Qwen 2.5 Instruct GGUF on loopback port 19301. Set `MODEL_URL` to change the inference address. Run one API process from the repository root.

```sh
uv run --with fastapi --with uvicorn --with httpx uvicorn demo.server:app --host 127.0.0.1 --port 19303
```

Set the base URL in [the client](apps/storefront/src/app/sourcing/desk.ts) to `http://127.0.0.1:19303/` before rebuilding for local API development. The checked-in bundle targets the public HTTPS service. In production the proxy limits requests to 32 KB. Analysis may take several seconds. A busy agent returns HTTP 429. If inference fails, retry the same step.

</details>

<details>
<summary><strong>React frontend and GitHub Pages build</strong></summary>

From `demo/`, use Node 22 and pnpm 11.

```sh
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --ignore-workspace run build
```

Serve `docs/` at `http://localhost:5173` so the API can validate the browser origin. For example, run `python -m http.server 5173 --bind 127.0.0.1 --directory docs` from the repository root.

</details>

<details>
<summary><strong>Medusa inventory, quote extraction and import</strong></summary>

I started with [Medusa B2B Starter at 45a3ce3](https://github.com/medusajs/b2b-starter/tree/45a3ce361e1bcd8bc48740859e4e6b928a704e41). Follow [upstream setup](UPSTREAM.md) for Next.js, Medusa and PostgreSQL. Open `/sourcing` on the storefront. The same React component powers the public demo. Medusa and the quote extractor run separately.

**Stock.** With BRK-42 inventory configured, save the authenticated Medusa admin response from [GET /admin/sourcing](apps/backend/src/api/admin/sourcing/route.ts) and import it in the desk. Each location uses stocked minus reserved units. Example snapshot shown below.

```json
{"sku":"BRK-42","depots":[{"name":"Berlin","stock":32}]}
```

**Offers.** Set `QUOTE_MODEL` to a PydanticAI model such as `openai:gpt-4.1-mini` and configure the provider key in your shell. This optional command sends the input text to the provider. Use the synthetic sample first.

```sh
uv run --with 'pydantic-ai>=1,<2' python quotes/extract.py < quotes/example.txt > offers.json
```

Check the output against the source before importing. Prices and flat freight are EUR cents. The desk accepts up to 50 offers per file.

```json
[{"supplier":"Axle Works","unit":3520,"shipping":6500,"days":4,"capacity":140}]
```

</details>

<details>
<summary><strong>Test the selection rules and agent handoffs</strong></summary>

```sh
node --experimental-strip-types --test demo/policy.test.mjs
uv run --with fastapi --with httpx python -m unittest demo.test_sourcing
```

</details>

<details>
<summary><strong>Resource limits and streaming</strong></summary>

Each review makes at most three sequential inference calls. The hosted demos share one model slot. On Linux, before each call the runtime samples host CPU idle time for half a second and checks available memory. Below 25% idle CPU or 850,000 kB available, the review stops and can be retried. The browser requests a private event stream on the same POST endpoint. Ordinary JSON clients receive the completed result.

</details>

---

[Vladislav Grigorev](https://vladislav77777.github.io/) · [MIT license](LICENSE)
