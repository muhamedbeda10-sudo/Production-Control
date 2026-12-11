"use server";

import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { engineBomParts, engineOrderParts } from "@/lib/server/tracking";
import { bomPartsSchema, orderPartsSchema } from "@/lib/schemas/orderParts";

// The Parts window: an MO's (#390) or a BoM's over all its MOs (#404) parts made / left / missing to date, for whom sees
// that line's Plan Tracker (the access matrix: tracker.read). Reads only.

const NOT_LOADED = "The production figures are not loaded yet: try again in a moment.";

export const orderPartsAction = action(orderPartsSchema, { can: "tracker.read", line: (i) => i.line }, async ({ line, mo }) => {
  const r = await engineOrderParts(line, mo);
  if (!r) throw new UserError(NOT_LOADED);
  return r;
}, "read the MO's parts");

export const bomPartsAction = action(bomPartsSchema, { can: "tracker.read", line: (i) => i.line }, async ({ line, bom }) => {
  const r = await engineBomParts(line, bom);
  if (!r) throw new UserError(NOT_LOADED);
  return r;
}, "read the BoM's parts");
