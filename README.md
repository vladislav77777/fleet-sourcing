# Fleet Sourcing

[Open the interactive buying desk](https://vladislav77777.github.io/fleet-sourcing/) · [Selection rules](apps/storefront/src/app/sourcing/policy.ts) · [Quote extractor](quotes/extract.py)

A depot needs 118 brake kits before its next service window. The lowest bid takes eight days. How much does a tighter deadline cost?

![Berlin sourcing decision](preview.png)

## Try the decision

- Keep Berlin at five days. Axle Works wins at €4,218.60 including freight.
- Change the deadline to eight days. Rhein Parts becomes eligible at €3,837.
- Cut the budget to €3,000. Approval is blocked.
- Select **Reset**, then **Review order**. Check the breakdown, approve and download the draft as JSON. No order is sent.

Use the sort menu to compare lead times or delivered prices. The dashed line marks the delivery deadline.

The TypeScript policy checks stock, deadline and delivered cost in integer cents. It selects a single supplier, breaking price ties by lead time. Approval freezes the current inputs. The simulation does not reserve stock or write to a purchasing system.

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

## Rebuild the static demo

From `demo/`, use Node 22 and pnpm 11.

```sh
pnpm --ignore-workspace install --frozen-lockfile --ignore-scripts
pnpm --ignore-workspace run build
```

Open `docs/index.html` or serve `docs/` over HTTP. The bundle is checked in for GitHub Pages. The preview runs locally in the browser with synthetic records and no API keys.

[Vladislav Grigorev](https://vladislav77777.github.io/) · [MIT license](LICENSE)
