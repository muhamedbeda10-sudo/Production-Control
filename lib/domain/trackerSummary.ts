import { STAGE_DONE_WORD } from "./terms";
import { ITEMS, TRACKER_STAGE_ORDER, finishDeptOf, isPaintExempt, stageValue, type Item, type TrackerStage } from "./constants";
import { LV_STAGES, lvStageOf, type LvStage, type LvState } from "./lv";
import type { ItemProgress } from "./trackerView";
import { planWeekMatches } from "./planWeek";
import { achievementOr } from "./achievement";

export interface TrackerFilters {
  q?: string; month?: string; status?: string; progress?: string; urgent?: string;
  product?: string; deptStage?: string;
  /** The plan's week (lib/domain/planWeek.ts): "WEEK 2" takes the orders of week 2 and of a range covering it. */
  week?: string;
}
interface CommonRow {
  mo: string; bom: string; soi: string | null; customer: string | null; status: string;
  urgent: boolean; months: string[]; hold: { onHold: boolean };
  /** The sheet's WEEK column — absent on a row that does not carry it. */
  planWeek?: string | null;
  complete: number; remaining: number;
  /** The MO's Achievement (the engine's: the average of its components, every stage counted, D221). */
  achievement?: number | null;
}
export interface MasterSummaryRow extends CommonRow {
  kva: string | null; required: number;
  items: Record<Item, ItemProgress & { delivered: number }>;
}
export interface LvSummaryRow extends CommonRow {
  product: string | null; family: string; fgCode: string | null; secItem: string | null;
  state: LvState;
  /** A box made part by part: the average of its parts at each stage (D221); the stage cards read it. */
  avg?: LvState;
}

/** An order of the plan whose quantity is 0: cancelled (Plan orders › One order, #400; its reason in Change history). A
 *  blank quantity is not a 0 (the plan readers refuse one). */
export const isCancelledOrder = (qty: unknown): boolean => qty === 0;
/** A Plan Tracker row of a cancelled order: closed with nothing to make (its plan quantity 0). */
export const isCancelledRow = (r: { status: string }, required: number): boolean => r.status === "closed" && required === 0;
/** A Plan Tracker row's Status word (the sheet's column and its export). */
export const orderStatusText = (r: { status: string; hold: { onHold: boolean } }, required: number): string =>
  isCancelledRow(r, required) ? "Cancelled" : r.status === "closed" ? "Closed" : r.hold.onHold ? "On hold" : "Open";

export function masterProgress(row: MasterSummaryRow): "complete" | "inprogress" | "notstarted" {
  if (row.required > 0 && row.complete >= row.required) return "complete";
  if (row.complete > 0 || ITEMS.some((it) => row.items[it].cut > 0 || row.items[it].weld > 0)) return "inprogress";
  return "notstarted";
}

/**
 * Whether an order is done at the stages picked in the Dept filter — every
 * component it needs is through each of them in full (its in-house share:
 * the order less what is outsourced). The core frame is never painted, so
 * Painting asks nothing of it. With nothing picked it is the order's last
 * making stage — painting, the core's shot blast. "Hide finished" leaves these
 * orders out, so a department's view lists only what it still owes.
 */
export function masterDoneAt(row: MasterSummaryRow, stages: readonly string[]): boolean {
  const asked = (it: Item) => row.items[it].eligible && !row.items[it].excluded && row.items[it].osp < row.required;
  const items = ITEMS.filter(asked);
  if (row.required <= 0 || items.length === 0) return false;
  return items.every((it) => {
    const c = row.items[it];
    const target = Math.max(0, row.required - c.osp);
    const picked = stages.length > 0 ? stages : [finishDeptOf(it)];
    return picked.every((st) => (st === "Painting" && isPaintExempt(it)) || stageValue(c, st) >= target);
  });
}

/** Closed orders pile up month after month: the tracker page sends them only
 *  when the Status filter asks for them (?closed=1), and their count always. */
export function openFirst<T extends { status: string }>(sheet: T[], withClosed: boolean) {
  const open = sheet.filter((r) => r.status !== "closed");
  return { rows: withClosed ? sheet : open, hasClosed: withClosed, closedTotal: sheet.length - open.length };
}

/** A BoM as the no-parts-map list names it (lower case, as lib/server/partsMap.ts sends it). */
export const partsMapKey = (bom: string) => bom.trim().toLowerCase();
/** Whether a BoM is on the no-parts-map list: its Parts # papers make no units (#268, #403). */
export const hasNoPartsMap = (bom: string, noMap: ReadonlySet<string>) => noMap.size > 0 && noMap.has(partsMapKey(bom));
/** The rows whose BoM has no Parts Map. */
export const noPartsMapRows = <T extends { bom: string }>(rows: readonly T[], noMap: ReadonlySet<string>): T[] =>
  noMap.size ? rows.filter((r) => hasNoPartsMap(r.bom, noMap)) : [];

/** Shared by the UI and the assistant: neither reinterprets the other's filters. */
export function filterMasterTracker<T extends MasterSummaryRow>(rows: readonly T[], f: TrackerFilters): T[] {
  const needle = (f.q ?? "").trim().toUpperCase();
  const status = f.status || "open"; // as on the screen: open orders unless asked
  return rows.filter((r) => {
    if (f.month && !(f.month === "—" ? r.months.length === 0 : r.months.includes(f.month))) return false;
    if (status === "hold") { if (!r.hold.onHold) return false; }
    else if (status !== "all" && r.status !== status) return false;
    if (needle && !`${r.mo} ${r.bom} ${r.soi ?? ""} ${r.customer ?? ""} ${r.kva ?? ""}`.toUpperCase().includes(needle)) return false;
    if (f.progress && masterProgress(r) !== f.progress) return false;
    if (f.week && !planWeekMatches(r.planWeek, f.week)) return false;
    return f.urgent !== "yes" || r.urgent;
  });
}

export function filterLvTracker<T extends LvSummaryRow>(rows: readonly T[], f: TrackerFilters): T[] {
  const needle = (f.q ?? "").trim().toUpperCase();
  const status = f.status || "open";
  return rows.filter((r) => {
    if (f.month && !r.months.includes(f.month)) return false;
    if (needle && !`${r.mo} ${r.bom} ${r.soi ?? ""} ${r.fgCode ?? ""} ${r.secItem ?? ""} ${r.customer ?? ""}`.toUpperCase().includes(needle)) return false;
    if (f.product && r.product !== f.product) return false;
    if (f.week && !planWeekMatches(r.planWeek, f.week)) return false;
    if (status === "hold") { if (!r.hold.onHold) return false; }
    else if (status !== "all" && r.status !== status) return false;
    if (f.urgent === "yes" && !r.urgent) return false;
    if (f.urgent === "no" && r.urgent) return false;
    if (f.progress === "none" && r.complete > 0) return false;
    if (f.progress === "partial" && !(r.complete > 0 && r.remaining > 0)) return false;
    if (f.progress === "done" && r.remaining > 0) return false;
    return true;
  });
}

export { TRACKER_STAGE_ORDER } from "./constants";
/** The departments picked in the tracker's filter ("Painting,Cut"), in
 *  pipeline order whatever order they were picked in. */
export function trackerStagesOf(picked = ""): string[] {
  const selected = new Set(picked.split(","));
  return TRACKER_STAGE_ORDER.filter((stage) => selected.has(stage));
}
/** The Close-out columns under the tracker's Dept filter (monthly and weekly):
 *  Close-out is one more pick of it. With nothing picked every column shows; once
 *  anything is picked, the ERP's show only when Close-out is picked too. Never for
 *  whom the column is switched off (`see`). */
export function showsCloseoutColumns(see: boolean, anyPicked: boolean, closeoutPicked: boolean): boolean {
  return see && (!anyPicked || closeoutPicked);
}
/** The Close-out pick's tooltip in the Dept filter. */
export const CLOSEOUT_PICK_LABEL = "Closed — the Closed columns; pick it alone or with departments to narrow the columns";
export function summaryStage(picked = ""): string {
  return trackerStagesOf(picked).at(-1) ?? "";
}

export function trackerItemStats(rows: readonly MasterSummaryRow[], stage = "") {
  return ITEMS.map((it) => {
    let need = 0, done = 0;
    // the core frame is never painted — nothing of it is owed at Painting
    const notPainted = stage === "Painting" && isPaintExempt(it);
    for (const r of rows) {
      const c = r.items[it];
      if (!c.eligible || c.excluded || notPainted) continue;
      const target = Math.max(0, r.required - c.osp);
      // no stage picked: the component's last one — painting, the core's shot blast
      const value = stageValue(c, stage || (isPaintExempt(it) ? "ShotBlast" : "Painting"));
      need += target;
      done += Math.min(value, target);
    }
    const doneWord = STAGE_DONE_WORD[(stage || (isPaintExempt(it) ? "ShotBlast" : "Painting")) as TrackerStage];
    return { it, doneWord, need, done, remaining: Math.max(0, need - done), pct: need > 0 ? done / need : null };
  });
}

/** The panels' stages picked in the LV tracker's Dept filter ("Painting,Punching"), in the order a panel passes them. */
export function lvStagesOf(picked = ""): LvStage[] {
  const selected = new Set(picked.split(","));
  return LV_STAGES.filter((s) => selected.has(s));
}

/**
 * The panels' "Hide finished": whether an order is through every picked
 * stage in full — a meter box as far as its slowest part, a pressed part's
 * punch counted once it is pressed. With nothing picked it is painting, the
 * panel's last making stage. An order with no quantity is never hidden.
 */
export function lvDoneAt(state: LvState, stages: readonly LvStage[]): boolean {
  if (state.required <= 0) return false;
  const picked = stages.length > 0 ? stages : (["Painting"] as const);
  return picked.every((st) => lvStageOf(state, st) >= state.required);
}

/** The stage cards: units through each stage against the units planned; a box made part by part counts at the average
 *  of its parts (D221), not its slowest part. */
export function lvStageStats(rows: readonly LvSummaryRow[]) {
  return LV_STAGES.map((stage) => ({
    stage,
    need: rows.reduce((sum, r) => sum + r.state.required, 0),
    done: rows.reduce((sum, r) => sum + Math.min(lvStageOf(r.avg ?? r.state, stage), r.state.required || Infinity), 0),
  }));
}

/** The LV sheet's Weld card: welded against required on the orders whose plan carries a Weld cell (the meter boxes and
 *  the panels the sheet's plans weld), the parts' average where an order has parts, as the Weld column reads. Null when
 *  no order shown has welding: no card then (audit LIVE-9). */
export function lvWeldStats(rows: readonly LvSummaryRow[]): { need: number; done: number } | null {
  let need = 0, done = 0, any = false;
  for (const r of rows) {
    const w = (r.avg ?? r.state).weld;
    if (w === undefined) continue;
    any = true;
    need += r.state.required;
    done += Math.min(w, r.state.required || Infinity);
  }
  return any ? { need, done } : null;
}

export function trackerTotals<T extends CommonRow>(rows: readonly T[], requiredOf: (r: T) => number) {
  const required = rows.reduce((sum, row) => sum + requiredOf(row), 0);
  const complete = rows.reduce((sum, row) => sum + row.complete, 0);
  return {
    orders: rows.length, required, complete, remaining: rows.reduce((sum, row) => sum + row.remaining, 0),
    // the MOs' Achievement weighted by their quantity, as the Plan Tracker and the Dashboard count it (D221)
    achievement: required > 0 ? rows.reduce((sum, row) => sum + requiredOf(row) * (achievementOr(row.achievement, row.complete, requiredOf(row)) ?? 0), 0) / required : null,
    onHold: rows.filter((r) => r.hold.onHold).length,
    urgent: rows.filter((r) => r.urgent).length,
    open: rows.filter((r) => r.status === "open").length,
  };
}
