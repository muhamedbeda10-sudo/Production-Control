"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import type { ProductLine } from "@/lib/domain/lines";
import { partsMapGaps, partsMapView, reviewMapChange, reviewPartsMap, saveMapChange, savePartsMap } from "@/lib/server/partsMap";
import { partsMapBomSchema, partsMapGapsSchema, partsMapViewSchema, reviewMapChangeSchema, saveMapChangeSchema, savePartsMapSchema } from "@/lib/schemas/partsMap";

// Parts maps on Plan orders: the transformer BoMs with no Parts Map lines and a map seeded from the cutting library,
// reviewed, then saved (#268); any map of a line shown, and its lines edited, added, voided or put back by hand, each
// reviewed first (#386). The right is the line's plan right (the same as its monthly file): the matrix's partsMap.edit.

const PLAN_RIGHT = { can: "partsMap.edit", line: (): ProductLine => "TR" } as const;
const ON_LINE = { can: "partsMap.edit", line: (i: { line: ProductLine }) => i.line } as const;
const ON_CHANGE = { can: "partsMap.edit", line: (i: { change: { line: ProductLine } }) => i.change.line } as const;
const NOT_LOADED = "The plan list is not loaded yet — try again in a minute.";
const SCREENS = ["/tracker", "/trace", "/dashboard", "/"];

/** The BoMs of the transformer plan (and `extra`: the new orders of a file under review) with no parts map. */
export const listPartsMapGaps = action(partsMapGapsSchema, PLAN_RIGHT, async ({ extra }) => {
  const got = await partsMapGaps(extra);
  if (!got) throw new UserError(NOT_LOADED, "error");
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
  for (const p of SCREENS) revalidatePath(p);
  return r.lines;
}, "save the parts map");

/** A line's maps, and the lines of `model` (voided ones too). */
export const readPartsMap = action(partsMapViewSchema, ON_LINE, async ({ line, model }) => {
  const v = await partsMapView(line, model);
  if (!v) throw new UserError(NOT_LOADED, "error");
  return v;
}, "read the parts map");

/** The review of a map line's change: the MOs whose figures move; `at` is what Confirm sends back. */
export const reviewMapLine = action(reviewMapChangeSchema, ON_CHANGE, async ({ change }) => {
  const r = await reviewMapChange(change);
  if ("error" in r) throw new UserError(r.error);
  return r;
}, "review the change");

/** Save a reviewed change of a map line. */
export const saveMapLine = action(saveMapChangeSchema, ON_CHANGE, async ({ change, at, reason }, { user }) => {
  const r = await saveMapChange(change, at, { id: user.id, name: user.name ?? user.email ?? null }, reason);
  if ("stale" in r) throw new UserError("The parts maps or the papers changed since the review: review it again.", "stale");
  if ("error" in r) throw new UserError(r.error);
  for (const p of SCREENS) revalidatePath(p);
  return true;
}, "save the change");
