// The MTR views beside the rows (brief phase 6, part 07): where the engine put each project's supply (Allocation), the
// disjoint balance of the supply at the cutoff (Reconciliation) and the Ready / Done split. Read off the engine's run
// (`mtrDetailsOf`: its own fill, RULE 3) and the stored rows, never a fill of its own. Ready = dispatched from our area,
// Done = received at the other end (Beda 14-12); any MTR line counts as delivered by us (unchanged), and a Done-only
// reading is information beside it. Pure: lib/server/mtrReconcile.ts reads.
import { isoOf } from "@/lib/domain/dates";
import type { MtrDetails } from "./engine";
import { mtrLive, type MtrEntry } from "./mtrView";

/** One destination order of a project's component supply. */
export interface MtrDest { mo: string; bom: string; need: number; supplied: number }
/** A project's component supply and where it went. `byModel` = lines whose MSN named a BoM of the project, `pool` =
 *  lines matching none (filled into its MOs in plan order), `excess` = what no MO of the plan needs. */
export interface MtrAllocRow {
  soi: string; component: string; counted: number; byModel: number; pool: number; allocated: number; excess: number;
  /** No TR order of the plan has this project + component: counted, placed on nothing. */
  noOrder: boolean;
  dests: MtrDest[];
  /** Lines of the project + component read by a fallback (a one-character MSN difference or no model match). */
  review: { day: string; mtr: string; msn: string; qty: number | null; flag: "typo" | "other"; bom: string }[];
}

/** The supply at the cutoff in disjoint parts: on the rows = not mapped + accessories + in pairs + counted; counted =
 *  allocated + excess + no order + unexplained (0 when the fill holds). `paired` = the pairs' pieces less the units they
 *  make (ADR 0108: the second box of each pair, and a box still waiting for its other). */
export interface MtrBalance {
  onRows: number; unmapped: number; accessory: number; paired: number; counted: number; allocated: number; excess: number; noOrder: number; unexplained: number;
  /** Rows the engine cannot count at all: a quantity that is not a number, a date that is not a day. */
  textQty: number; noDate: number;
  unmappedItems: { item: string; qty: number }[];
}

/** Ready (dispatched) against Done (received): pieces and rows; `other` = any other status, counted as delivered too. */
export interface MtrStatusSplit { ready: number; readyRows: number; done: number; doneRows: number; other: number; otherRows: number }

/** One TR MO whose delivered units differ when only Done rows count (information: the counting rule is unchanged). */
export interface DoneOnlyDiff { mo: string; delivered: number; doneOnly: number; diff: number }

const k3 = (soi: string, component: string) => `${soi.trim().toLowerCase()}|${component.trim().toLowerCase()}`;
const sum = (m: Record<string, number>) => Object.values(m).reduce((t, v) => t + v, 0);

export function mtrAllocationOf(d: MtrDetails): MtrAllocRow[] {
  const rows = new Map<string, MtrAllocRow>();
  const row = (soi: string, component: string) => {
    const k = k3(soi, component);
    return rows.get(k) ?? rows.set(k, { soi: soi.trim(), component: component.trim(), counted: 0, byModel: 0, pool: 0, allocated: 0, excess: 0, noOrder: true, dests: [], review: [] }).get(k)!;
  };
  for (const a of d.alloc) {
    const r = row(a.soi, a.component);
    r.noOrder = false; r.allocated += a.supplied;
    r.dests.push({ mo: a.mo, bom: a.bom, need: a.need, supplied: a.supplied });
  }
  for (const [key, q] of Object.entries(d.counted)) {
    const [soi, component, bom] = key.split("|");
    const r = row(soi, component);
    r.counted += q;
    if (bom) r.byModel += q; else r.pool += q;
  }
  for (const [key, q] of Object.entries(d.over)) { const [soi, component] = key.split("|"); row(soi, component).excess += q; }
  for (const v of d.review) {
    row(v.soi, v.part).review.push({ day: isoOf(v.d), mtr: v.mtr, msn: v.msn, qty: typeof v.q === "number" ? v.q : null, flag: v.flag === "typo" ? "typo" : "other", bom: v.bom });
  }
  // only what the MTR touched: a project + component with supply, or an order the supply reached
  return [...rows.values()].filter((r) => r.counted > 0 || r.allocated > 0)
    .sort((a, b) => Number(b.noOrder) - Number(a.noOrder) || b.excess - a.excess || a.soi.localeCompare(b.soi) || a.component.localeCompare(b.component));
}

export function mtrBalanceOf(d: MtrDetails, entries: readonly MtrEntry[], cutoff: string): MtrBalance {
  const live = entries.filter(mtrLive);
  const onRows = live.reduce((t, e) => t + (e.day && e.day <= cutoff && e.qty !== null ? e.qty : 0), 0);
  const counted = sum(d.counted), unmapped = sum(d.unmapped), accessory = sum(d.accessory);
  const allocRows = mtrAllocationOf(d);
  const allocated = allocRows.reduce((t, r) => t + r.allocated, 0), excess = sum(d.over);
  const noOrder = allocRows.filter((r) => r.noOrder).reduce((t, r) => t + r.counted, 0);
  return {
    onRows, unmapped, accessory, paired: d.paired, counted, allocated, excess, noOrder, unexplained: counted - allocated - excess - noOrder,
    textQty: live.filter((e) => e.qty === null).length, noDate: live.filter((e) => !e.day).length,
    unmappedItems: Object.entries(d.unmapped).map(([item, qty]) => ({ item, qty })).sort((a, b) => b.qty - a.qty),
  };
}

export function mtrStatusSplit(entries: readonly MtrEntry[]): MtrStatusSplit {
  const s: MtrStatusSplit = { ready: 0, readyRows: 0, done: 0, doneRows: 0, other: 0, otherRows: 0 };
  for (const e of entries) {
    if (!mtrLive(e) || !e.day || e.qty === null) continue;
    const st = e.status.trim().toLowerCase();
    if (st === "ready") { s.ready += e.qty; s.readyRows++; } else if (st === "done") { s.done += e.qty; s.doneRows++; } else { s.other += e.qty; s.otherRows++; }
  }
  return s;
}

/** The TR MOs whose delivered units change when only Done rows count, the larger change first. */
export function doneOnlyDiffs(now: ReadonlyMap<string, number>, doneOnly: ReadonlyMap<string, number>): DoneOnlyDiff[] {
  return [...now].map(([mo, delivered]) => ({ mo, delivered, doneOnly: doneOnly.get(mo) ?? 0, diff: (doneOnly.get(mo) ?? 0) - delivered }))
    .filter((x) => x.diff !== 0).sort((a, b) => a.diff - b.diff || a.mo.localeCompare(b.mo));
}

/** A status word as the views show it: Ready = dispatched from our area, Done = received at the other end. */
export const mtrStatusWord = (status: string): string => {
  const st = status.trim().toLowerCase();
  return st === "ready" ? "Ready · dispatched" : st === "done" ? "Done · received" : status;
};
