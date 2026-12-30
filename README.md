# Fleet Sourcing

[Open the interactive buying desk](https://vladislav77777.github.io/fleet-sourcing/) · [Selection rules](apps/storefront/src/app/sourcing/policy.ts) · [Quote extractor](quotes/extract.py)

A depot needs 118 brake kits before its next service window. The lowest bid takes eight days. How much does a tighter deadline cost?

![Berlin sourcing decision](preview.png)

## Try the decision

- Keep Berlin at five days. Axle Works wins at €4,218.60 including freight.
- Change the deadline to eight days. Rhein Parts becomes eligible at €3,837.
- Cut the budget to €3,000. Approval is blocked.
- Select **Reset**, then **Run agent & review**. Check the breakdown, approve and download the order as JSON. No order is sent.

Use the sort menu to compare lead times or delivered prices. The dashed line marks the delivery deadline.

The TypeScript policy checks stock, deadline and delivered cost in integer cents. It selects a single supplier, breaking price ties by lead time. Approval freezes the current inputs. The sandbox never sends an order or reserves stock.

## Live sandbox

Use **Cost by deadline** to see how the lowest eligible bid changes as the delivery window widens. Local previews recalculate immediately. When you request a review, the [FastAPI service](demo/server.py) reruns the same TypeScript policy in Node.js. Qwen 2.5 1.5B selects a cost or delivery check, inspects the result and suggests a follow-up. The server stores the proposed order in SQLite. Approval requires its ID and original session token. Repeated approval returns the same order.

Review sends the selected depot, stock, deadline, budget and bids to the API. Only calculated facts reach the model. Use synthetic data only. The server keeps the latest order per session for up to 24 hours of access after the last write, subject to capacity. The optional Medusa and PydanticAI integrations below run separately.

## Connect your inputs

This is an adaptation of [Medusa B2B Starter at 45a3ce3](https://github.com/medusajs/b2b-starter/tree/45a3ce361e1bcd8bc48740859e4e6b928a704e41). Follow [upstream setup](UPSTREAM.md) for Next.js, Medusa and PostgreSQL. Open `/sourcing` on the storefront. The same component powers Pages.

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

## Run the sandbox API

Use Node 22.14+ on PATH and Python 3.12+. The service runs the TypeScript policy in a subprocess. Start llama.cpp with a Qwen 2.5 Instruct GGUF on loopback port 19301. Set `MODEL_URL` to change the inference address. Run one API process from the repository root.

```sh
uv run --with fastapi --with uvicorn --with httpx uvicorn demo.server:app --host 127.0.0.1 --port 19303
```

Set the base URL in [the client](apps/storefront/src/app/sourcing/desk.ts) to `http://127.0.0.1:19303/` before rebuilding for local API development. The checked-in bundle targets the public HTTPS service. In production the proxy limits requests to 32 KB. Analysis may take several seconds. A busy agent returns HTTP 429. If inference fails, retry the same step.

## Rebuild the frontend

From `demo/`, use Node 22 and pnpm 11.

```sh
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --ignore-workspace run build
```

Serve `docs/` at `http://localhost:5173` so the API can validate the browser origin. For example, run `python -m http.server 5173 --bind 127.0.0.1 --directory docs` from the repository root.

[Vladislav Grigorev](https://vladislav77777.github.io/) · [MIT license](LICENSE)
