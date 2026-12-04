// The machine plan: a cutting plan accepted in Planning (the planning app
// under /planning/, lib/domain/planning.ts), brought into this app line by
// line — day × machine × order (MO) × item × part, with the sheet it is cut
// from — so each machine sees what it cuts each day, the operator ticks
// what was cut, and the plan shows what is done and what is not.
//
// Pure: reading the planner's plan, the plan's days, the progress of each
// line and of each order's item, and the units a Daily log still lacks.

import { isItem } from "./constants";

/** What the planner's GET /api/plan answers (core/plans.py read_plan), the parts read here. */
export interface PlannerPlan {
  path: string;
  name: string;
  title?: string | null;
  days: string[];
  bodor?: Record<string, unknown>[];
  profiles?: Record<string, unknown>[];
  fins?: Record<string, unknown>[];
  check?: { verdict?: string | null } | null;
}

/** One line as stored (CutPlanLine) before the machine is matched. */
export interface PlanLineIn {
  dayLabel: string;
  day: string; // ISO yyyy-mm-dd
  kind: "sheet" | "profile" | "fin";
  planMachine: string;
  model: string;
  mo: string;
  item: string;
  part: string;
  partSize: string;
  material: string;
  thkMm: number | null;
  sheetSize: string;
  units: number;
  qtyPcs: number;
  sheets: number | null;
  note: string | null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A plan day ("07-Dec Mon") as a date: the year that puts it nearest to
 *  `near` (the plan is about the weeks around its import). Null when the
 *  label is not a day. */
export function planDayISO(label: string, near: Date): string | null {
  const m = /^\s*(\d{1,2})-([A-Za-z]{3})\b/.exec(label ?? "");
  if (!m) return null;
  const month = MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
  const day = Number(m[1]);
  if (month < 0 || day < 1 || day > 31) return null;
  const y = near.getUTCFullYear();
  let best: Date | null = null;
  for (const year of [y - 1, y, y + 1]) {
    const d = new Date(Date.UTC(year, month, day));
    if (d.getUTCMonth() !== month) continue; // 31-Feb
    if (!best || Math.abs(d.getTime() - near.getTime()) < Math.abs(best.getTime() - near.getTime())) best = d;
  }
  return best ? best.toISOString().slice(0, 10) : null;
}

// The planner's day sheets name a machine as a person reads it ("Bodor 1",
// "Hegstar"); Plant setup keys it by the library's code (Machine.planCode:
// BOD1, HEG). Audit C1: matched by name, no plan line found its machine.
const PLAN_MACHINE_NAMES: Record<string, string> = {
  "BODOR 1": "BOD1", "BODOR LASER 1": "BOD1", "BODOR 2": "BOD2", "BODOR LASER 2": "BOD2",
  HEGSTAR: "HEG", "FIN MACHINE": "FIN", FIN: "FIN", SAW: "SAW",
};

/** The library's code of a machine the plan names (a code passes as it is). */
export function planMachineCode(name: string): string {
  const k = name.trim().toUpperCase().replace(/\s+/g, " ");
  return PLAN_MACHINE_NAMES[k] ?? k.replace(/\s+/g, "");
}

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const n = Number(String(v ?? "").replace(",", "."));
  return String(v ?? "").trim() !== "" && Number.isFinite(n) ? n : null;
};
const whole = (v: unknown): number => Math.max(0, Math.round(num(v) ?? 0));

/** The plan's lines out of the planner's answer: every sheet part (lasers,
 *  punches), profile (Hegstar) and fin panel, each on its day and machine.
 *  Rows without a day, machine, part or pieces are left out (and counted). */
export function planLines(plan: PlannerPlan, near: Date): { lines: PlanLineIn[]; skipped: number } {
  const out: PlanLineIn[] = [];
  let skipped = 0;
  const add = (kind: PlanLineIn["kind"], r: Record<string, unknown>, qtyKey: string) => {
    const dayLabel = str(r["Day"]);
    const day = planDayISO(dayLabel, near);
    const planMachine = planMachineCode(str(r["Machine"]));
    const part = str(r["Part"]);
    const qtyPcs = whole(r[qtyKey]);
    if (!day || !planMachine || !part || qtyPcs <= 0) {
      skipped++;
      return;
    }
    out.push({
      dayLabel, day, kind, planMachine,
      model: str(r["Model (BOM)"]),
      mo: str(r["MO"]),
      item: str(r["Assy"]).toUpperCase(),
      part,
      partSize: str(r["Part size (mm)"] ?? r["Size"]),
      material: str(r["Material"]),
      thkMm: num(r["Thk (mm)"]),
      sheetSize: str(r["Sheet size"]),
      units: whole(r["Units"]),
      qtyPcs,
      sheets: kind === "sheet" ? num(r["Sheets"]) : null,
      note: str(r["Note"]) || null,
    });
  };
  for (const r of plan.bodor ?? []) add("sheet", r, "Qty (pcs)");
  for (const r of plan.profiles ?? []) add("profile", r, "Qty (pcs)");
  for (const r of plan.fins ?? []) add("fin", r, "Panels");
  return { lines: out, skipped };
}

/** The sheet a line is cut from, as a person reads it: "3 mm · ST37 · 1500 x 3000". */
export function sheetLabel(l: { thkMm: number | null; material: string; sheetSize: string }): string {
  return [l.thkMm !== null ? `${l.thkMm} mm` : "", l.material, l.sheetSize].filter(Boolean).join(" · ");
}

/** A line's state: how much of it is cut. */
export type LineState = "done" | "part" | "open";

export function lineState(planned: number, cut: number): LineState {
  if (cut >= planned && planned > 0) return "done";
  return cut > 0 ? "part" : "open";
}

/** One line as the progress reads it. */
export interface ProgressLine {
  model: string;
  mo: string;
  item: string;
  part: string;
  units: number;
  qtyPcs: number;
  cutPcs: number;
  /** Pieces cut on a plan this one replaced, counted here (see carryPieces). */
  carriedPcs?: number;
}

/** The pieces a line has: cut on it, and carried from a plan it replaced. */
export const donePcs = (l: { cutPcs: number; carriedPcs?: number }): number => l.cutPcs + (l.carriedPcs ?? 0);

/** A plan line's state, counting the pieces carried onto it. */
export const lineStateOf = (l: { qtyPcs: number; cutPcs: number; carriedPcs?: number }): LineState => lineState(l.qtyPcs, donePcs(l));

/** The order key of a line: its MO, or its BOM when it has none. */
export const orderKey = (l: { model: string; mo: string }): string => l.mo || `BOM:${l.model}`;

/** The key of an order's item (the item upper-cased) — what completeUnits,
 *  Planning's credited units, the Daily log's standing and a plan's carried
 *  Daily log units are all keyed by. */
export const itemKey = (order: string, item: string): string => `${order}|${item.toUpperCase()}`;

/** itemKey of a line's order (its MO, or its BOM when it has none). */
export const unitKey = (l: { model: string; mo: string; item: string }): string => itemKey(orderKey(l), l.item);

/** The key of one part of an order's item (leftover and carried pieces). */
export const partKey = (l: { model: string; mo: string; item: string; part: string }): string => `${unitKey(l)}|${l.part}`;

type PartTotal = { pcs: number; units: number; done: number };

/** Each order's item and, under it, each part's pieces planned, units
 *  planned and pieces done over the lines. */
function partTotals(lines: readonly ProgressLine[]): Map<string, { model: string; mo: string; item: string; parts: Map<string, PartTotal> }> {
  const by = new Map<string, { model: string; mo: string; item: string; parts: Map<string, PartTotal> }>();
  for (const l of lines) {
    const k = unitKey(l);
    const a = by.get(k) ?? { model: l.model, mo: l.mo, item: l.item, parts: new Map<string, PartTotal>() };
    const p = a.parts.get(l.part) ?? { pcs: 0, units: 0, done: 0 };
    p.pcs += l.qtyPcs;
    p.units += l.units;
    p.done += donePcs(l);
    a.parts.set(l.part, p);
    by.set(k, a);
  }
  return by;
}

/** Complete units an item's part totals make: for every part, the pieces
 *  done over the pieces one unit takes (the plan's pieces over its units);
 *  as many as its scarcest part allows, never more than the plan asks. */
function unitsOf(parts: ReadonlyMap<string, PartTotal>): { planned: number; complete: number } {
  // the units the plan asks of the item: the most any of its parts is planned for
  const planned = Math.max(0, ...[...parts.values()].map((p) => p.units));
  let complete = planned;
  for (const p of parts.values()) {
    if (p.units <= 0 || p.pcs <= 0) continue;
    complete = Math.min(complete, Math.floor((p.done * p.units) / p.pcs + 1e-9));
  }
  return { planned, complete: Math.max(0, complete) };
}

/** Complete units of each order's item the cut pieces make (unitsOf), keyed unitKey. */
export function completeUnits(lines: readonly ProgressLine[]): Map<string, { model: string; mo: string; item: string; planned: number; complete: number }> {
  const out = new Map<string, { model: string; mo: string; item: string; planned: number; complete: number }>();
  for (const [k, a] of partTotals(lines)) out.set(k, { model: a.model, mo: a.mo, item: a.item, ...unitsOf(a.parts) });
  return out;
}

/** The units to add to the Daily log for an item: what the cut pieces make,
 *  less what the Daily log already holds for that order's item since the
 *  plan's first day (from any source — a unit recorded by hand on the
 *  Fabrication page is not recorded twice). Only an item the Daily log
 *  counts (CF, TC, TN, CB…) and an order with an MO. */
export function dailyLogDelta(complete: number, recorded: number, item: string, mo: string): number {
  if (!mo || !isItem(item)) return 0;
  return Math.max(0, Math.floor(complete) - Math.floor(recorded));
}

/** The pieces a replaced plan cut that no counted unit used: for every part
 *  of an order's item, the pieces it has less those its counted units take.
 *  The counted units are what Planning credited the plan with when it built
 *  the newer plan (`credited`, keyed unitKey), else its complete units:
 *  units it completed after that build are not in Planning's count, so their
 *  pieces carry too and are not cut twice. Keyed partKey. A part planned
 *  without units has no units to take its pieces, so all of them are left. */
export function leftoverPieces(lines: readonly ProgressLine[], credited?: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [k, a] of partTotals(lines)) {
    const counted = credited ? credited.get(k) ?? 0 : unitsOf(a.parts).complete;
    for (const [part, p] of a.parts) {
      const used = p.units > 0 ? Math.ceil((counted * p.pcs) / p.units - 1e-9) : 0;
      const left = Math.max(0, p.done - used);
      if (left > 0) out.set(`${k}|${part}`, left);
    }
  }
  return out;
}

/** Planning's credited units of a plan, out of its Actual cuts rows (the
 *  cut units of each row), keyed unitKey. */
export function creditedUnits(rows: readonly { model: string; mo: string; assy: string; cut_units: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) {
    const k = unitKey({ ...r, item: r.assy });
    out.set(k, (out.get(k) ?? 0) + Math.max(0, Math.floor(r.cut_units)));
  }
  return out;
}

/** A plan a newer one replaces, as the carry reads it. */
export interface ReplacedPlan {
  lines: readonly ProgressLine[];
  /** Planning's credited units (creditedUnits); undefined when Planning has none for it. */
  credited?: ReadonlyMap<string, number>;
  /** The complete units it wrote to the Daily log, keyed unitKey… */
  logged: ReadonlyMap<string, number>;
  /** …and those it counted as written for the plans it replaced in turn (its carriedLogged). */
  carriedLogged: Readonly<Record<string, number>>;
}

/** What a newer plan takes over from the plans it replaces (decision 13):
 *  the pieces they cut beyond their counted units (leftoverPieces, summed),
 *  and per order's item the complete units they put on the Daily log beyond
 *  Planning's count — their pieces come along, and so does their Daily log
 *  (CutPlan.carriedLogged). Only an order with an MO goes to the Daily log. */
export function carryFromReplaced(plans: readonly ReplacedPlan[]): { leftover: Map<string, number>; carriedLogged: Record<string, number> } {
  const leftover = new Map<string, number>();
  const carriedLogged: Record<string, number> = {};
  for (const p of plans) {
    for (const [k, n] of leftoverPieces(p.lines, p.credited)) leftover.set(k, (leftover.get(k) ?? 0) + n);
    if (!p.credited) continue;
    for (const [k, u] of completeUnits(p.lines)) {
      if (!u.mo) continue;
      const wrote = (p.logged.get(k) ?? 0) + (p.carriedLogged[k] ?? 0);
      const extra = Math.max(0, Math.min(wrote, u.complete) - (p.credited.get(k) ?? 0));
      if (extra > 0) carriedLogged[k] = (carriedLogged[k] ?? 0) + extra;
    }
  }
  return { leftover, carriedLogged };
}

/** A plan's carriedLogged as stored (JSON), read as numbers. */
export function readCarriedLogged(json: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (json && typeof json === "object") for (const [k, v] of Object.entries(json)) if (Number(v) > 0) out[k] = Number(v);
  return out;
}

/** Spread a replaced plan's leftover pieces (leftoverPieces) over the new
 *  plan's lines of the same order's item and part, earliest day first, none
 *  past what a line asks (spec #124, decision 13: the new plan cuts only the
 *  missing parts of a part-cut unit). Gives the pieces carried onto each line
 *  (in the lines' order) and the pieces no line took (ahead). */
export function carryPieces(
  lines: readonly { day: string; model: string; mo: string; item: string; part: string; qtyPcs: number }[],
  leftover: ReadonlyMap<string, number>,
): { carried: number[]; ahead: number } {
  const left = new Map(leftover);
  const carried = lines.map(() => 0);
  const order = lines.map((_, i) => i).sort((a, b) => lines[a].day.localeCompare(lines[b].day) || a - b);
  for (const i of order) {
    const k = partKey(lines[i]);
    const n = Math.min(left.get(k) ?? 0, lines[i].qtyPcs);
    if (n <= 0) continue;
    carried[i] = n;
    left.set(k, (left.get(k) ?? 0) - n);
  }
  return { carried, ahead: [...left.values()].reduce((s, n) => s + n, 0) };
}
