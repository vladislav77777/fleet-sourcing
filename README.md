# Fleet Sourcing

The Berlin depot has 32 brake kits on the shelf and needs 150 for the next maintenance window. Six of the 24 quotes meet the stock, cost and five-day delivery limits. The desk also covers seven other depots.

[Open the buying desk](https://vladislav77777.github.io/fleet-sourcing/) and select day 8 on the chart. The lowest eligible quote switches from Axle Works to Rhein Parts. Waiting three more days saves €381.60.

[![Play Fleet Sourcing demo · Choosing a supplier for 118 brake kits (28 seconds)](docs/video-cover.png)](https://vladislav77777.github.io/fleet-sourcing/video.html)

[Watch the 28-second walkthrough](https://vladislav77777.github.io/fleet-sourcing/video.html) · [MP4](https://vladislav77777.github.io/fleet-sourcing/walkthrough.mp4) · [Screenshot](preview.png)

## How much does the deadline cost?

Here are three bids from the [sample catalog](apps/storefront/src/app/sourcing/catalog.json). Click a supplier in the demo to see how freight and quantity affect the total.

| Supplier | Price per kit | Freight | Delivered cost for 118 kits | Lead time |
| --- | ---: | ---: | ---: | ---: |
| Orbit Supply | €39.90 | €0 | €4,708.20 | 2 days |
| Axle Works | €35.20 | €65 | €4,218.60 | 4 days |
| Rhein Parts | €31.50 | €120 | €3,837.00 | 8 days |

The chart shows the lowest cost for each deadline, including quotes that exceed the budget. Try setting the budget to €4,000. The five-day order is blocked, but the eight-day order still works.

Now switch to Hamburg. It needs 142 kits. Axle Works only has 140, so it drops out even if you give it more time. The [selection rule](apps/storefront/src/app/sourcing/policy.ts) assumes a single supplier will fill the entire order. It compares prices in integer cents and uses the shorter lead time to break ties.

## What happens when I request a review?

Changing the deadline runs the calculation in the browser. **Run review** sends the bids, depot, stock, budget and deadline to [FastAPI](demo/server.py). The [Node process](demo/evaluate.mjs) runs the same TypeScript rule on the server.

The cheapest eligible bid sets a baseline. The server excludes bids over your premium limit or total budget. Logistics checks delivery time or stock coverage. Supplier risk receives the proposal and looks for a counteroffer using another criterion. Buyer receives both reports and the baseline. Each role uses a separate prompt and a restricted tool set on the same Qwen 2.5 1.5B instance.

Open **Team** during a review to follow the [live handoffs](demo/agents.py). Select a role to see its incoming and outgoing messages. Look for the **Rule** label on deterministic checks. The downloaded order includes the decision record.

With **Agent choice**, Buyer picks among the baseline and the distinct bids the team retrieved. A single option goes straight to the order rules. Try a short buyer instruction, then use **Edit request** to compare another review. The instruction is a preference. For a binding priority, use **Fastest**, **Most reliable** or **Lowest cost**. These modes use the full permitted pool and break ties by delivered cost and then lead time. The review identifies whether policy or the agent selected the supplier. The on-time percentages are synthetic and come from the sample catalog by supplier name.

The API saves the draft in SQLite. Approval requires the draft ID and the browser session that created it. If the client retries approval, the API returns the same order. You can download the result as JSON. No order goes to a supplier and no inventory is reserved.

## Trying your own quotes

Use sample data in the public demo. **Import JSON** accepts an array of up to 50 quotes. The API keeps the latest order in each session for up to 24 hours after the last write, subject to capacity. The model receives your buyer instructions and calculated facts about the bids. Use demo data only.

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

Run `node --experimental-strip-types --test demo/policy.test.mjs` on Node 22.14+.

## Running the API locally

The server reads available memory from `/proc/meminfo` on Linux.

Use Node 22.14+ on PATH and Python 3.12+. The service runs the TypeScript policy in a subprocess. Start llama.cpp with a Qwen 2.5 Instruct GGUF on loopback port 19301. Set `MODEL_URL` to change the inference address. Run one API process from the repository root.

```sh
uv run --with fastapi --with uvicorn --with httpx uvicorn demo.server:app --host 127.0.0.1 --port 19303
```

Set the base URL in [the client](apps/storefront/src/app/sourcing/desk.ts) to `http://127.0.0.1:19303/` before rebuilding for local API development. The checked-in bundle targets the public HTTPS service. In production the proxy limits requests to 32 KB. Analysis may take several seconds. A busy agent returns HTTP 429. If inference fails, retry the same step.

## Working on the React frontend

From `demo/`, use Node 22 and pnpm 11.

```sh
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --ignore-workspace run build
```

Serve `docs/` at `http://localhost:5173` so the API can validate the browser origin. For example, run `python -m http.server 5173 --bind 127.0.0.1 --directory docs` from the repository root.

[Vladislav Grigorev](https://vladislav77777.github.io/) · [MIT license](LICENSE)

### Shared server limits

Each review makes at most three sequential inference calls. The hosted demos share one model slot. Before each call the runtime samples host CPU idle time for half a second and checks available memory. Below 25% idle CPU or 850,000 kB available, the review stops and can be retried. The browser requests a private event stream on the same POST endpoint. Ordinary JSON clients receive the completed result.
