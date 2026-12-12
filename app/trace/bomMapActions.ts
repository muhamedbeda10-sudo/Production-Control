"use server";

import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { engineBomMap } from "@/lib/server/bomMap";
import { bomMapSchema } from "@/lib/schemas/bomMap";

// Trace's Map tab (#536, ADR 0063): one BoM drawn down to each part, or one of its MOs, for whom sees that line's Plan
// Tracker (the access matrix: tracker.read, as the Parts window). Reads only; fixes go through the parts maps' own
// change (app/tracker/partsMapActions.ts).

export const bomMapAction = action(bomMapSchema, { can: "tracker.read", line: (i) => i.line }, async ({ line, bom, mo }) => {
  const r = await engineBomMap(line, bom, mo || null);
  if (!r) throw new UserError("No order of this line's plans carries it, or the production figures are not loaded yet: try again in a moment.");
  return r;
}, "read the BoM's map");
