import { z } from "zod";
import { anyText } from "./common";

// Parts maps on Plan orders (app/tracker/partsMapActions.ts).

/** The new orders' BoMs of a file under review, beside the plan's own. */
export const partsMapGapsSchema = z.object({
  extra: z.array(z.unknown()).optional().transform((l) => (l ?? []).filter((b): b is string => typeof b === "string").slice(0, 500)),
});

export const partsMapBomSchema = z.object({ bom: anyText });

/** Save the reviewed map: the review's moment and signature, so a map or plan changed since is refused. */
export const savePartsMapSchema = z.object({ bom: anyText, at: z.coerce.number(), sig: anyText });
