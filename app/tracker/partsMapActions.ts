"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import type { ProductLine } from "@/lib/domain/lines";
import { importMap, NOT_LOADED, partsMapGaps, partsMapView, reviewMapChange, saveMapChange } from "@/lib/server/partsMap";
import { pasteMapSchema, partsMapGapsSchema, partsMapViewSchema, reviewMapChangeSchema, saveMapChangeSchema } from "@/lib/schemas/partsMap";

// Parts maps: the transformer BoMs with no Parts Map lines (#268, their map is made line by line or pasted, #848); any
// map of a line shown, and its lines edited, added, voided or put back by hand, each
// reviewed first (#386). The right is the line's plan right (the same as its monthly file): the matrix's partsMap.edit.

const PLAN_RIGHT = { can: "partsMap.edit", line: (): ProductLine => "TR" } as const;
const ON_LINE = { can: "partsMap.edit", line: (i: { line: ProductLine }) => i.line } as const;
const ON_CHANGE = { can: "partsMap.edit", line: (i: { change: { line: ProductLine } }) => i.change.line } as const;
const SCREENS = ["/log/quality", "/tracker", "/trace", "/reports", "/"];
const byOf = (user: { id: number; name: string | null; email: string | null }) => ({ id: user.id, name: user.name ?? user.email ?? null });

/** The BoMs of the transformer plan (and `extra`: the new orders of a file under review) with no parts map. */
export const listPartsMapGaps = action(partsMapGapsSchema, PLAN_RIGHT, async ({ extra }) => {
  const got = await partsMapGaps(extra);
  if (!got) throw new UserError(NOT_LOADED, "error");
  return got;
}, "list the BoMs with no parts map");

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
  const r = await saveMapChange(change, at, byOf(user), reason);
  if ("stale" in r) throw new UserError("The parts maps or the papers changed since the review: review it again.", "stale");
  if ("error" in r) throw new UserError(r.error);
  for (const p of SCREENS) revalidatePath(p);
  return true;
}, "save the change");

export const pasteBomMap = action(pasteMapSchema, PLAN_RIGHT, async ({bom,data,confirm},{user})=>{
  const r=await importMap(bom,data,confirm,byOf(user));
  if ("error" in r) throw new UserError(r.error ?? "Invalid map");
  if ("stale" in r) throw new UserError("The plan, papers or map changed. Review again.","stale");
  if ("lines" in r) for(const p of SCREENS) revalidatePath(p);
  return r;
},"import an approved parts map");
