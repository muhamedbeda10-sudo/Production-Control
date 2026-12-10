"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { planPermKey } from "@/lib/domain/permissions";
import { partsMapGaps, reviewPartsMap, savePartsMap } from "@/lib/server/partsMap";
import { partsMapBomSchema, partsMapGapsSchema, savePartsMapSchema } from "@/lib/schemas/partsMap";

// Parts maps on Plan orders (#268): the transformer BoMs with no Parts Map lines, and a map seeded from the cutting
// library, reviewed, then saved. The right is the transformer plan's (the same as its monthly file).

const PLAN_RIGHT = { perm: planPermKey("TX") };

/** The BoMs of the transformer plan (and `extra`: the new orders of a file under review) with no parts map. */
export const listPartsMapGaps = action(partsMapGapsSchema, PLAN_RIGHT, async ({ extra }) => {
  const got = await partsMapGaps(extra);
  if (!got) throw new UserError("The plan list is not loaded yet — try again in a minute.", "error");
  return got;
}, "list the BoMs with no parts map");

/** A BoM's map seeded from the library: nothing is written. */
export const reviewBomPartsMap = action(partsMapBomSchema, PLAN_RIGHT, async ({ bom }) => {
  const r = await reviewPartsMap(bom);
  if ("error" in r) throw new UserError(r.error);
  return r;
}, "seed the parts map");

/** Save the reviewed map; answers the lines saved. */
export const saveBomPartsMap = action(savePartsMapSchema, PLAN_RIGHT, async ({ bom, at, sig }, { user }) => {
  const r = await savePartsMap(bom, at, sig, { id: user.id, name: user.name ?? user.email ?? null });
  if ("stale" in r) throw new UserError("The parts map or the plan list changed since this review: here it is seeded again.", "stale");
  if ("error" in r) throw new UserError(r.error);
  for (const p of ["/tracker", "/trace", "/dashboard", "/"]) revalidatePath(p);
  return r.lines;
}, "save the parts map");
