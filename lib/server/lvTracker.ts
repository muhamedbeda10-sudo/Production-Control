import "server-only";
import { cache } from "react";
import { holdView, type HoldView } from "@/lib/domain/hold";
import { prisma } from "@/lib/db";
import { loadMasterOrdersOf } from "./loads";
import { LV_ITEM, lvComplete, type LvState } from "@/lib/domain/lv";
import { lvUnitFromSums, mbKindOf, type MbKind, type MbPartState } from "@/lib/domain/meterBox";
import { shownStageTotal } from "@/lib/domain/trackerEdit";
import { isCloseoutExactOrder } from "@/lib/domain/trackerCloseout";
import { closeoutClosedOf } from "./closeoutClosings";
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
  /** Closed in the ERP: the Done rows of the Close-out log born from the panel's own
   *  painting — null for an order planned before CLOSEOUT_EXACT_FROM (not counted),
   *  undefined when not read (only getLvTrackerWithCloseout reads it). */
  closeoutClosed?: number | null;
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
    };
  });
});

/** The panels' tracker with the ERP's closings — the Plan Tracker screen's, the
 *  assistant's and its sheet's: the orders planned from October 2026 on count
 *  them exactly, as the transformers' do; the older ones read null. */
export const getLvTrackerWithCloseout = cache(async (): Promise<LvTrackerRow[]> => {
  const rows = await getLvTracker();
  const exact = new Set(rows.filter((r) => isCloseoutExactOrder({ months: r.months })).map((r) => r.mo));
  const closed = await closeoutClosedOf([...exact], "LV");
  // an order made part by part closes from its parts' paintings as well as its whole rows
  return rows.map((r) => ({ ...r, closeoutClosed: exact.has(r.mo) ? closed(r.mo, LV_ITEM) + (r.parts ?? []).reduce((s, p) => s + closed(r.mo, p.item), 0) : null }));
});
