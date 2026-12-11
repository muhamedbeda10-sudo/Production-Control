"use server";

import { action } from "@/lib/server/action";
import { engineOrderParts } from "@/lib/server/tracking";
import { orderPartsSchema } from "@/lib/schemas/orderParts";

// An MO's Parts window (#390): each component's parts made / left / missing to date, for whom sees that line's Plan
// Tracker (the access matrix: tracker.read). Reads only.

export const orderPartsAction = action(orderPartsSchema, { can: "tracker.read", line: (i) => i.line }, async ({ line, mo }) => {
  const r = await engineOrderParts(line, mo);
  return r ?? { blocks: [], countedTo: null };
}, "read the MO's parts");
