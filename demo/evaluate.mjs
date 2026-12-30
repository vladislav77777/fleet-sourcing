import { readFileSync } from "node:fs";
import { rank } from "../apps/storefront/src/app/sourcing/policy.ts";
const { quotes, stock, days, budget } = JSON.parse(readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(rank(quotes, 150 - stock, days, budget)));
