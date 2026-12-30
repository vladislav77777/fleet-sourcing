import type {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

// Export a read-only snapshot for the desk. No customer data or credentials.
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const sku = "BRK-42";
  const { data: items } = await query.graph({
    entity: "inventory_item",
    fields: [
      "sku",
      "location_levels.location_id",
      "location_levels.stocked_quantity",
      "location_levels.reserved_quantity",
    ],
    filters: { sku },
  });
  const levels = items[0]?.location_levels ?? [];
  const depots = levels.flatMap((level) =>
    level
      ? [
          {
            name: level.location_id,
            stock: Math.max(
              0,
              Number(level.stocked_quantity) - Number(level.reserved_quantity),
            ),
          },
        ]
      : [],
  );
  res.json({ sku, depots });
}
