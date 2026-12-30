# Fleet Sourcing

The Berlin depot has 32 brake kits on the shelf and needs 150 for the next maintenance window. Three suppliers can fill the order. The cheapest one needs eight days. The depot has five.

[Open the buying desk](https://vladislav77777.github.io/fleet-sourcing/) and select day 8 on the chart. You can also use the arrow keys to preview a deadline and Enter to apply it. The order switches from Axle Works to Rhein Parts. Waiting three more days saves €381.60.

[![Berlin depot showing the cost of ordering 118 brake kits at different delivery deadlines](preview.png)](https://vladislav77777.github.io/fleet-sourcing/)

## How much does the deadline cost?

Here are the three bids for Berlin. Click a supplier in the demo to see how freight and quantity affect the total.

| Supplier | Price per kit | Freight | Delivered cost for 118 kits | Lead time |
| --- | ---: | ---: | ---: | ---: |
| Orbit Supply | €39.90 | €0 | €4,708.20 | 2 days |
| Axle Works | €35.20 | €65 | €4,218.60 | 4 days |
| Rhein Parts | €31.50 | €120 | €3,837.00 | 8 days |

The chart shows the lowest cost for each deadline, including quotes that exceed the budget. Try setting the budget to €4,000. The five-day order is blocked, but the eight-day order still works.

Now switch to Hamburg. It needs 142 kits. Axle Works only has 140, so it drops out even if you give it more time. The [selection rule](apps/storefront/src/app/sourcing/policy.ts) assumes a single supplier will fill the entire order. It compares prices in integer cents and uses the shorter lead time to break ties.

## What happens when I request a review?

Changing the deadline runs the calculation in the browser. **Run agent & review** sends the bids, depot, stock, budget and deadline to [FastAPI](demo/server.py). The [Node process](demo/evaluate.mjs) runs the same TypeScript rule on the server.

Qwen 2.5 1.5B chooses whether to check the price difference or look for a faster eligible supplier. A read-only function calculates the answer and passes it back to the model for a suggested check. For example, with the original five-day deadline, switching from Axle Works to Orbit Supply buys two days for €489.60.

The API saves the draft in SQLite. Approval requires the draft ID and the browser session that created it. If the client retries approval, the API returns the same order. You can download the result as JSON. No order goes to a supplier and no inventory is reserved.

## Trying your own quotes

Use sample data in the public demo. **Import JSON** accepts an array of up to 50 quotes. The API keeps the latest order in each session for up to 24 hours after the last write, subject to capacity. The model receives calculated facts about the bids.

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
