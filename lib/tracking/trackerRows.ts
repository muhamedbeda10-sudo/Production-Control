import type { HoldView } from "@/lib/domain/hold";
import type { Item } from "@/lib/domain/constants";
import { LV_ITEM, type LvState } from "@/lib/domain/lv";
import type { MbKind, MbPartState } from "@/lib/domain/meterBox";

// The Plan Tracker's rows, both lines. The engine's result fills them
// (lib/tracking/oldTracker.ts); the screens, Trace and the assistant read them.

/** The transformers' row: one per MO. */
export interface MasterTrackerRow {
  mo: string;
  bom: string;
  soi: string | null;
  /** The plan sheet's customer column (PRI / SEC …). */
  customer: string | null;
  urgent: boolean;
  kva: string | null;
  rating: string | null;
  /** The plan sheet's own spec columns, shown beside KVA. */
  fins: string | null;
  crcSize: string | null;
  colorRal: string | null;
  /** Typed on the tracker — no plan sheet carries it. */
  sfm: string | null;
  required: number; // planQty
  // eligible = the order needs this component by rule (base four always; AR/MB
  // only when KVA/rating match). excluded = admin marked it N/A. A component
  // gates completion only when eligible && !excluded.
  // closeoutClosed: the Closed column — the order's Delivered when the column was opened
  // plus the Close-out log rows of its own closings ticked Done since
  // (lib/domain/trackerCloseout.ts closedTotals); set by the Plan Tracker screen (app/tracker/page.tsx)
  items: Record<Item, { cut: number; weld: number; paint: number; shp: number; delivered: number; osp: number; excluded: boolean; eligible: boolean; closeoutClosed?: number }>;
  welded: number; // MIN (weld + osp) over the REQUIRED items
  complete: number; // MIN (paint + osp) over the REQUIRED items — drives Left + Achievement
  remaining: number;
  achievement: number | null;
  status: string; // open | closed
  /** ⏸ paused by the planner — tinted on the tracker, out of every queue. */
  hold: HoldView;
  priority: boolean; // ⭐ flagged by the admin — shows on every dept worklist
  months: string[]; // every monthly plan the MO appeared in (e.g. ["July 2026", "August 2026"])
  /** The week of its month the plan puts it in (the sheet's WEEK column), or null. */
  planWeek?: string | null;
  /** A qty a plan import brought and held back for the planner: the sheet's
   *  figure and the plan it came with. Null when nothing is waiting. */
  pendingQty: { to: number; month: string | null } | null;
}

/** The LV row: one per panel or meter-box order; a meter box made part by part
 *  carries its parts too, and stands where its slowest part does. */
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
   *  undefined when not read (the Plan Tracker screen sets it, app/tracker/page.tsx). */
  closeoutClosed?: number;
}

/** The units of a panel order closed on the ERP: its whole rows, and — made part
 *  by part — its parts' paintings as well. */
export const lvClosedUnits = (closed: (mo: string, item: string) => number, mo: string, parts: readonly { item: string }[] | null): number =>
  closed(mo, LV_ITEM) + (parts ?? []).reduce((s, p) => s + closed(mo, p.item), 0);
