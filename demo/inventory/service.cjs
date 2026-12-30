const { MedusaModule } = require("@medusajs/framework/modules-sdk");
const { readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const sku = "BRK-42";
const fixtures = {
  Berlin: 32,
  Hamburg: 8,
  Leipzig: 90,
  Dresden: 48,
  Cologne: 64,
  Bremen: 22,
  Munich: 15,
  Frankfurt: 72,
};
const clientUrl =
  process.env.DATABASE_URL ||
  readFileSync(process.env.CREDENTIALS_DIRECTORY + "/db", "utf8").trim();
const options = {
  database: {
    clientUrl,
    driverOptions: { connection: { ssl: false } },
    pool: { min: 0, max: 2 },
  },
};
const modulePath = "@medusajs/inventory";
async function main() {
  const init = process.argv.includes("--init");
  if (init)
    await MedusaModule.migrateUp({
      moduleKey: "inventory",
      modulePath,
      options,
    });
  const { inventory } = await MedusaModule.bootstrap({
    moduleKey: "inventory",
    defaultPath: modulePath,
    declaration: { resolve: modulePath, options },
  });
  let [item] = await inventory.listInventoryItems({ sku });
  if (init && !item)
    item = await inventory.createInventoryItems({ sku, title: "Brake kits" });
  const levels = () =>
    inventory.listInventoryLevels({ inventory_item_id: item.id });
  if (init) {
    const existing = await levels();
    for (const [location_id, stocked_quantity] of Object.entries(fixtures)) {
      if (!existing.some((l) => l.location_id === location_id))
        await inventory.createInventoryLevels({
          inventory_item_id: item.id,
          location_id,
          stocked_quantity,
        });
    }
    console.log("Inventory levels:", (await levels()).length);
    process.exit(0);
  }
  if (!item) throw Error("Initialize BRK-42 before starting");
  createServer(async (req, res) => {
    if (req.method !== "GET" || req.url !== "/stock")
      return res.writeHead(404).end();
    try {
      const rows = await levels();
      const depots = rows
        .map((l) => ({
          name: l.location_id,
          stock: Math.max(
            0,
            Number(l.stocked_quantity) - Number(l.reserved_quantity),
          ),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ sku, depots }));
    } catch {
      res.writeHead(503).end();
    }
  }).listen(19306, "127.0.0.1");
}
main().catch((e) => {
  console.error(String(e.stack).replaceAll(clientUrl, "[private]"));
  process.exit(1);
});
