import { z } from "zod";

// Parts maps on Plan orders (app/tracker/partsMapActions.ts).

/** The new orders' BoMs of a file under review, beside the plan's own. */
export const partsMapGapsSchema = z.object({
  extra: z.array(z.unknown()).optional().transform((l) => (l ?? []).filter((b): b is string => typeof b === "string").slice(0, 500)),
});

export const partsMapBomSchema = z.object({ bom: z.unknown().transform((b) => String(b ?? "")) });

/** Save the reviewed map: the review's moment and signature, so a map or plan changed since is refused. */
export const savePartsMapSchema = z.object({ bom: z.unknown().transform((b) => String(b ?? "")), at: z.coerce.number(), sig: z.unknown().transform((s) => String(s ?? "")) });
