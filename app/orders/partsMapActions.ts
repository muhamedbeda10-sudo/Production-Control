"use server";

import { action } from "@/lib/server/action";
import { refreshFigures } from "@/lib/server/refresh";
import { UserError } from "@/lib/server/errors";
import type { ProductLine } from "@/lib/domain/lines";
import { oneOrder } from "@/lib/server/oneOrder";
import { pageDay } from "@/lib/server/pageDay";
import { importMap, NOT_LOADED, partsMapView, reviewMapChange, saveMapChange } from "@/lib/server/partsMap";
import { mapOrdersSchema, pasteMapSchema, partsMapViewSchema, reviewMapChangeSchema, saveMapChangeSchema } from "@/lib/schemas/partsMap";

// Parts maps (#268, a map made line by line or pasted, #848; the BoMs with no map are on Gaps › Map gaps, #1054): any
// map of a line shown, and its lines edited, added, voided or put back by hand, each
// reviewed first (#386). The right is the line's plan right (the same as its monthly file): the matrix's partsMap.edit.

const PLAN_RIGHT = { can: "partsMap.edit", line: (): ProductLine => "TR" } as const;
const ON_LINE = { can: "partsMap.edit", line: (i: { line: ProductLine }) => i.line } as const;
const ON_CHANGE = { can: "partsMap.edit", line: (i: { change: { line: ProductLine } }) => i.change.line } as const;
const byOf = (user: { id: number; name: string | null; email: string | null }) => ({ id: user.id, name: user.name ?? user.email ?? null });

/** A line's maps, and the lines of `model` (voided ones too). */
export const readPartsMap = action(partsMapViewSchema, ON_LINE, async ({ line, model, counts }) => {
  const v = await partsMapView(line, model, counts);
  if (!v) throw new UserError(NOT_LOADED, "error");
  return v;
}, "read the parts map");

/** What the orders of a map have made of its parts, on the newest recorded day (#1333); null = no order of it is on the plan. */
export const readMapOrders = action(mapOrdersSchema, ON_LINE, async ({ line, model }) => {
  const { newest } = await pageDay({}), one = await oneOrder(line, { bom: model }, newest);
  return one && { needs: one.needs, orders: one.rows.length, day: newest };
}, "read what the orders of the map have made");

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
  refreshFigures();
  return true;
}, "save the change");

export const pasteBomMap = action(pasteMapSchema, PLAN_RIGHT, async ({bom,data,confirm},{user})=>{
  const r=await importMap(bom,data,confirm,byOf(user));
  if ("error" in r) throw new UserError(r.error ?? "Invalid map");
  if ("stale" in r) throw new UserError("The plan, papers or map changed. Review again.","stale");
  if ("lines" in r) refreshFigures();
  return r;
},"import an approved parts map");
