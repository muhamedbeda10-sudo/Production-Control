// The machine plan: a cutting plan accepted in Planning (the planning app
// under /planning/, lib/domain/planning.ts), brought into this app line by
// line — day × machine × order (MO) × item × part, with the sheet it is cut
// from — so each machine sees what it cuts each day, the operator ticks
// what was cut, and the plan shows what is done and what is not.
//
// Pure: reading the planner's plan, the plan's days, the progress of each
// line and of each order's item, the units a Daily log still lacks, and the
// actual cuts the planner takes back for the backlog.

import { isItem, type Item } from "./constants";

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
}

/** The order key of a line: its MO, or its BOM when it has none. */
export const orderKey = (l: { model: string; mo: string }): string => l.mo || `BOM:${l.model}`;

/** Complete units of each order's item the cut pieces make: for every part
 *  of the item, the pieces cut over the pieces one unit takes (the plan's
 *  pieces over its units); the item has as many complete units as its
 *  scarcest part allows, never more than the plan asks. */
export function completeUnits(lines: readonly ProgressLine[]): Map<string, { model: string; mo: string; item: string; planned: number; complete: number }> {
  type Acc = { model: string; mo: string; item: string; parts: Map<string, { pcs: number; units: number; cut: number }> };
  const by = new Map<string, Acc>();
  for (const l of lines) {
    const k = `${orderKey(l)}|${l.item}`;
    const a = by.get(k) ?? { model: l.model, mo: l.mo, item: l.item, parts: new Map() };
    const p = a.parts.get(l.part) ?? { pcs: 0, units: 0, cut: 0 };
    p.pcs += l.qtyPcs;
    p.units += l.units;
    p.cut += l.cutPcs;
    a.parts.set(l.part, p);
    by.set(k, a);
  }
  const out = new Map<string, { model: string; mo: string; item: string; planned: number; complete: number }>();
  for (const [k, a] of by) {
    // the units the plan asks of the item: the most any of its parts is planned for
    const planned = Math.max(0, ...[...a.parts.values()].map((p) => p.units));
    let complete = planned;
    for (const p of a.parts.values()) {
      const perUnit = p.units > 0 ? p.pcs / p.units : 0;
      if (perUnit <= 0) continue;
      complete = Math.min(complete, Math.floor(p.cut / perUnit + 1e-9));
    }
    out.set(k, { model: a.model, mo: a.mo, item: a.item, planned, complete: Math.max(0, complete) });
  }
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

/** The planner's open-demand row (GET /api/plan/actuals). */
export interface PlannerActualRow {
  model: string;
  so: string;
  mo: string;
  assy: string;
  planned_units: number;
  cut_units: number;
  status: string;
  cut_source: string;
  editable?: boolean;
}

/** The actual cuts to send back to Planning for an accepted plan — every
 *  editable row, the units the Daily log holds for its MO and item since
 *  the plan's first day, never more than planned (the planner refuses
 *  more). The rest of a row stays backlog for the next plan. */
export function actualsPayload(rows: readonly PlannerActualRow[], cutOf: (mo: string, item: Item) => number): { model: string; so: string; mo: string; assy: string; cut: number }[] {
  return rows
    .filter((r) => r.editable !== false && r.status !== "carried" && r.cut_source !== "workbook")
    .map((r) => {
      const item = r.assy.toUpperCase();
      const cut = r.mo && isItem(item) ? Math.floor(cutOf(r.mo, item)) : 0;
      return { model: r.model, so: r.so ?? "", mo: r.mo ?? "", assy: r.assy, cut: Math.max(0, Math.min(r.planned_units, cut)) };
    });
}
