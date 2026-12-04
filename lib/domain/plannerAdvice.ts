// The planner's results as the assistant reads them (lib/server/ai/tools/
// planner.ts): the comparison of every plan method with every nesting method
// ranked by the plant's own rules, one day of a week plan, a what-if against
// its base. Pure functions over the planner's JSON (97_App/core/runner.py
// compare_status / sim_status, engine/scheduler report) — the ranking is the
// app's, never the model's, so the same results always rank the same way.

import { isFridayISO, parseISODate, toISODate } from "@/lib/domain/dates";

/** The engine's methods (97_App/core/runner.py PLAN_METHODS / NEST_METHODS), in its order. */
export const PLAN_METHODS = ["as_file", "by_model", "complete_sets", "least_scrap"] as const;
export const NEST_METHODS = ["operator", "repeat_fill", "hybrid", "auto"] as const;
export type PlanMethod = (typeof PLAN_METHODS)[number];
export type NestMethod = (typeof NEST_METHODS)[number];
/** The assemblies the cutting plan schedules (engine ASSY). */
export const PLAN_ASSY = ["CF", "TC", "TN", "CB"] as const;
export type PlanAssy = (typeof PLAN_ASSY)[number];

export const PLAN_METHOD_LABEL: Readonly<Record<PlanMethod, string>> = {
  as_file: "As file (oven order)", by_model: "By model", complete_sets: "Complete sets first", least_scrap: "Least scrap",
};
export const NEST_METHOD_LABEL: Readonly<Record<NestMethod, string>> = {
  operator: "Operator", repeat_fill: "Repeat + fill gaps (default)", hybrid: "Full mixed hybrid", auto: "Auto",
};

export interface PlanDay {
  day: string;
  date: string;
  sets?: number;
  units?: Partial<Record<PlanAssy, number>>;
  complete_sets?: number;
  issued?: number;
  net?: number;
  blocks?: number;
  waste?: number;
  late_units?: number;
  capacity?: Partial<Record<PlanAssy, number>>;
}

export interface PlanKpis {
  days?: number;
  sets?: number;
  issued?: number;
  waste?: number;
  blocks?: number;
  late_units?: number;
  late_unit_days?: number;
  max_late_days?: number;
  avg_set_day?: number;
  week_end?: string | null;
  fits_in_week?: boolean;
  overflow_units?: Partial<Record<PlanAssy, number>>;
  [k: string]: unknown;
}

export interface NestTotals { sheets?: number; lower_bound?: number; scrap_pct?: number; programs?: number; pulled_pcs?: number; operator_sheets?: number }

/** One plan method's row of the planner's comparison (compare_status). */
export interface CompareRow {
  plan_method: string;
  running?: boolean;
  kpis?: PlanKpis;
  per_day?: PlanDay[];
  nest?: Record<string, NestTotals> | null;
  error?: string;
}

/** One plan method x nesting method, with what the plant ranks it on. */
export interface Combo {
  rank: number;
  plan_method: PlanMethod;
  /** null: the nesting preview did not run for this plan method. */
  nest_method: NestMethod | null;
  /** Complete sets finished inside the plan week (up to its last working day). */
  week_complete_sets: number;
  late_units: number;
  /** Units that do not fit in the week (carried to next week). */
  overflow_units: number;
  /** Sheets of the nesting preview (null: the preview did not run). */
  sheets: number | null;
  scrap_pct: number | null;
  programs: number | null;
  avg_set_day: number | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const sumOf = (o: Partial<Record<string, number>> | undefined) => Object.values(o ?? {}).reduce<number>((s, v) => s + (num(v) ?? 0), 0);

/** The days of a week plan inside its week (date ≤ week_end); all days when the week end is not known. */
export function weekDays(days: readonly PlanDay[], weekEnd: string | null | undefined): PlanDay[] {
  return weekEnd ? days.filter((d) => d.date <= weekEnd) : [...days];
}

/** The plant's order of preference (Beda's rules: no late, the most complete
 *  sets each day, nothing carried over, then the fewest sheets and programs);
 *  ties go to the engine's own method order, so the ranking is fixed. */
export function compareCombos(a: Omit<Combo, "rank">, b: Omit<Combo, "rank">): number {
  const nullLast = (x: number | null, y: number | null) => (x === null ? (y === null ? 0 : 1) : y === null ? -1 : x - y);
  return a.late_units - b.late_units
    || b.week_complete_sets - a.week_complete_sets
    || a.overflow_units - b.overflow_units
    || nullLast(a.sheets, b.sheets)
    || nullLast(a.programs, b.programs)
    || nullLast(a.avg_set_day, b.avg_set_day)
    || PLAN_METHODS.indexOf(a.plan_method) - PLAN_METHODS.indexOf(b.plan_method)
    || nestOrder(a.nest_method) - nestOrder(b.nest_method);
}

const nestOrder = (m: NestMethod | null) => (m === null ? NEST_METHODS.length : NEST_METHODS.indexOf(m));

/** Every finished plan method x nesting method of a comparison, best first. */
export function rankCombos(rows: readonly CompareRow[]): Combo[] {
  const out: Omit<Combo, "rank">[] = [];
  for (const r of rows) {
    if (!r.kpis || !(PLAN_METHODS as readonly string[]).includes(r.plan_method)) continue;
    const k = r.kpis;
    const base = {
      plan_method: r.plan_method as PlanMethod,
      week_complete_sets: weekDays(r.per_day ?? [], k.week_end).reduce((s, d) => s + (num(d.complete_sets) ?? 0), 0),
      late_units: num(k.late_units) ?? 0,
      overflow_units: sumOf(k.overflow_units),
      avg_set_day: num(k.avg_set_day),
    };
    const nest = r.nest ?? {};
    const methods = NEST_METHODS.filter((m) => nest[m]);
    // no nesting preview: ranked on the plan alone, never on a sheet count of another kind
    if (methods.length === 0) out.push({ ...base, nest_method: null, sheets: null, scrap_pct: null, programs: null });
    for (const m of methods) out.push({ ...base, nest_method: m, sheets: num(nest[m].sheets), scrap_pct: num(nest[m].scrap_pct), programs: num(nest[m].programs) });
  }
  return out.sort(compareCombos).map((c, i) => ({ rank: i + 1, ...c }));
}

/** Why the best combination wins over the next one, in a few words — the first rule that tells them apart. */
export function whyFirst(best: Combo, next: Combo | undefined): string {
  if (!next) return "the only combination that finished";
  if (best.late_units !== next.late_units) return `fewer late units (${best.late_units} vs ${next.late_units})`;
  if (best.week_complete_sets !== next.week_complete_sets) return `more complete sets in the week (${best.week_complete_sets} vs ${next.week_complete_sets})`;
  if (best.overflow_units !== next.overflow_units) return `fewer units carried past the week (${best.overflow_units} vs ${next.overflow_units})`;
  if (best.sheets !== next.sheets) return `fewer sheets (${best.sheets ?? "?"} vs ${next.sheets ?? "?"})`;
  if (best.programs !== next.programs) return `fewer cutting programs (${best.programs ?? "?"} vs ${next.programs ?? "?"})`;
  if (best.avg_set_day !== next.avg_set_day) return `sets finished earlier in the week (average day ${best.avg_set_day ?? "?"} vs ${next.avg_set_day ?? "?"})`;
  return "a tie on every measure — the engine's method order decides";
}

/** One day of a plan, picked by its ISO date ("2026-12-06") or the engine's label ("06-Dec Sun"). */
export function pickDay<T extends { day: string; date?: string }>(days: readonly T[], day: string): T | null {
  const want = day.trim().toLowerCase();
  return days.find((d) => d.date === day.trim() || d.day.toLowerCase() === want) ?? null;
}

/** The engine's label of an ISO date ("2026-12-06" → "06-Dec Sun"), as plan sheets and per_day name days. */
export function engineDayLabel(iso: string): string | null {
  const d = parseISODate(iso);
  if (!d) return null;
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  const wd = d.toLocaleString("en-US", { weekday: "short", timeZone: "UTC" });
  return `${String(d.getUTCDate()).padStart(2, "0")}-${mon} ${wd}`;
}

/** The planner's default first day: the working day after today (Friday is off). */
export function nextWorkDayISO(todayISO: string): string {
  const d = parseISODate(todayISO) ?? new Date();
  let iso = toISODate(new Date(d.getTime() + 86_400_000));
  if (isFridayISO(iso)) iso = toISODate(new Date(d.getTime() + 2 * 86_400_000));
  return iso;
}

/** One model's sets on a day (engine report sets_plan). */
export interface SetsPlanRow { model: string; day: string; sets: number }

/** A what-if's base and scenario, side by side: each KPI that changed, and what moved. */
export function whatIfDelta(base: PlanKpis, scenario: PlanKpis): { kpi: string; base: number; scenario: number }[] {
  const keys = ["days", "sets", "issued", "waste", "blocks", "late_units", "late_unit_days", "max_late_days", "avg_set_day"] as const;
  const out: { kpi: string; base: number; scenario: number }[] = [];
  for (const k of keys) {
    const b = num(base[k]);
    const s = num(scenario[k]);
    if (b !== null && s !== null && b !== s) out.push({ kpi: k, base: b, scenario: s });
  }
  const ob = sumOf(base.overflow_units);
  const os = sumOf(scenario.overflow_units);
  if (ob !== os) out.push({ kpi: "overflow_units", base: ob, scenario: os });
  return out;
}
