import "server-only";
import { cache } from "react";
import { holdView, type HoldView } from "@/lib/domain/hold";
import { prisma } from "@/lib/db";
import { loadMasterOrdersOf } from "./loads";
import { LV_ITEM, lvComplete, type LvState } from "@/lib/domain/lv";
import { lvUnitFromSums, mbKindOf, type MbKind, type MbPartState } from "@/lib/domain/meterBox";
import { shownStageTotal } from "@/lib/domain/trackerEdit";
import { closedOf } from "./closeoutClosings";
import { ledgerItemWhere } from "./line";

// The LV panels' tracker: one row per panel order, its position on the
// chain read off the ledger — the same ledger the transformers write, under
// the panel's own stage names and item code. A meter box made part by part
// carries its parts too, and stands where its slowest part does.

export interface LvTrackerRow {
  mo: string;
  bom: string;
  soi: string | null;
  urgent: boolean;
  customer: string | null;
  product: string | null;
  /** The plan it came from — "" the panels', "MB" the meter boxes'. */
  family: string;
  fgCode: string | null;
  secItem: string | null;
  /** The paint the plan names for it (RAL-7035 …), or null. */
  colorRal: string | null;
  ospEncloser: number;
  remarks: string | null;
  materialsRemarks: string | null;
  /** The box (or panel): on a meter box made part by part, where its slowest part stands. */
  state: LvState;
  /** A box made part by part (engine rows): each stage at the AVERAGE of its parts (mbBoxAverage, D221) — what its
   *  stage cells, its BOM group and the stage cards show; `state` keeps the slowest part. Absent on a one-piece row. */
  avg?: LvState;
  /** Double / Single meter box, or USS panel, made part by part; null for one piece. */
  mbKind: MbKind | null;
  /** The planner's own say over the split, kept on the order (D / S / N), or null. */
  mbKindSet: string | null;
  /** Each part's position, in the plant's order — null for one piece. */
  parts: MbPartState[] | null;
  complete: number;
  remaining: number;
  achievement: number | null;
  status: string;
  /** ⏸ paused by the planner — tinted on the tracker, out of every stage's list. */
  hold: HoldView;
  priority: boolean;
  months: string[];
  /** The week of its month the plan puts it in (the sheet's WEEK column), or null. */
  planWeek?: string | null;
  /** The Closed column: the order's Delivered when the column was opened plus the
   *  Close-out log rows born from its own paintings and ticked Done since —
   *  undefined when not read (only getLvTrackerWithCloseout reads it). */
  closeoutClosed?: number;
}

/** Request-cached: the panels' dashboards and their stage table read it in one request. */
export const getLvTracker = cache(async (): Promise<LvTrackerRow[]> => {
  const [orders, sums] = await Promise.all([
    loadMasterOrdersOf("LV"), // the panels, whatever line is on screen — the Floor draws both lines
    prisma.handoverEntry.groupBy({
      by: ["mo", "item", "dept"],
      where: { mo: { not: null }, ...ledgerItemWhere("LV") },
      _sum: { qty: true },
    }),
  ]);
  const done = new Map<string, number>();
  for (const s of sums) if (s.mo) done.set(`${s.mo}|${s.item}|${s.dept}`, s._sum.qty ?? 0);

  return orders.map((o) => {
    const mbKind = mbKindOf(o);
    const { state, parts } = lvUnitFromSums(o.planQty, (item, dept) => done.get(`${o.mo}|${item}|${dept}`) ?? 0, mbKind, shownStageTotal);
    const complete = lvComplete(state);
    return {
      mo: o.mo, bom: o.bom, soi: o.soi, urgent: o.urgent, customer: o.customer, product: o.product, family: o.family, fgCode: o.fgCode,
      secItem: o.secItem, colorRal: o.colorRal, ospEncloser: o.ospEncloser, remarks: o.remarks, materialsRemarks: o.materialsRemarks,
      state, mbKind, mbKindSet: o.mbKind, parts, complete,
      remaining: Math.max(0, o.planQty - complete),
      achievement: o.planQty > 0 ? complete / o.planQty : null,
      status: o.status, hold: holdView(o), priority: o.priority,
      months: (o.months || o.source || "").split(",").map((s) => s.trim()).filter(Boolean),
      planWeek: o.planWeek,
    };
  });
});

/** The units of a panel order closed on the ERP: its whole rows, and — made part
 *  by part — its parts' paintings as well. */
export const lvClosedUnits = (closed: (mo: string, item: string) => number, mo: string, parts: readonly { item: string }[] | null): number =>
  closed(mo, LV_ITEM) + (parts ?? []).reduce((s, p) => s + closed(mo, p.item), 0);

/** The panels' tracker with its Closed column — the Plan Tracker screen's, the
 *  assistant's and its sheet's, counted as the transformers' is. */
export const getLvTrackerWithCloseout = cache(async (): Promise<LvTrackerRow[]> => {
  const rows = await getLvTracker();
  const closed = await closedOf(rows.map((r) => r.mo), "LV");
  return rows.map((r) => ({ ...r, closeoutClosed: lvClosedUnits(closed, r.mo, r.parts) }));
});
