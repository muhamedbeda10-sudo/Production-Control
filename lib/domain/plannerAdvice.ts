// The planner's results as the assistant reads them (lib/server/ai/tools/
// planner.ts): the comparison of every plan method with every nesting method
// ranked by the plant's own rules, one day of a week plan, a what-if against
// its base. Pure functions over the planner's JSON (97_App/core/runner.py
// compare_status / sim_status, engine/scheduler report) — the ranking is the
// app's, never the model's, so the same results always rank the same way.

import { SHEET_ITEMS } from "@/lib/domain/constants";
import { normMo, typedMo } from "@/lib/domain/mo";
import { dateFromDayNumber, dayNumber, factoryToday, isFridayISO, parseISODate, toISODate, MONTH_SHORT, WEEKDAY_SHORT } from "@/lib/domain/dates";

/** The engine's methods (97_App/core/runner.py PLAN_METHODS / NEST_METHODS), in its order. */
export const PLAN_METHODS = ["as_file", "by_model", "complete_sets", "least_scrap", "fit_nesting"] as const;
/** The methods the Manual plan session plans beside the person's Day layout (the engine's four; Fit the nesting is not
 *  one of them: its days may pass the day's units, ADR 0067). */
export const MANUAL_BASE_METHODS = PLAN_METHODS.filter((m) => m !== "fit_nesting");
export const NEST_METHODS = ["operator", "repeat_fill", "hybrid", "auto"] as const;
type PlanMethod = (typeof PLAN_METHODS)[number];
type NestMethod = (typeof NEST_METHODS)[number];
/** Cutting is due this many days before the oven day (the plant's rule, D067). */
export const LEAD_DAYS = 4;
/** The settings of the plan method Fit the nesting as the planner defaults them (ADR 0067; its rule holds them,
 *  planner fit_nesting.py): the net sheets a day may hold, and the minutes to change a program (information).
 *  The defaults and the ranges are held equal to the rule's and the planner screen's by plannerAdvice.test.ts. */
export const FIT_DEFAULTS = { sheets_per_day: 90, change_min: 15 } as const;
export const FIT_LIMITS = { sheets_per_day: [1, 500], change_min: [0, 120] } as const;
/** ADR 0069 the plan's own inputs on its order lines (Fit the nesting only): the most lines a list takes (the rule's MAX_LINES). */
export const FIT_MAX_LINES = 60;
/** An order line of the planner's demand: its model (BoM), SO and MO ("" = none). */
export interface PlanLine { model: string; so: string; mo: string }
/** An order line as the person names it: its MO; the model or the SO only when the MO alone is on more than one line. */
export interface LinePick { mo: string; model?: string; so?: string }
export interface FitSettings {
  sheets_per_day?: number; change_min?: number;
  /** the orders this plan cuts first, before everything else and the backlog too, in this order */
  orders_first?: LinePick[];
  /** an oven loading day typed for an order, for this plan only (the weekly sheet keeps its own) */
  oven_days?: (LinePick & { day: string })[];
}
/** A run's `fit` as the planner takes it: the two figures, and the picked lines as the planner's own order lines. */
export interface FitRun { sheets_per_day: number; change_min: number; orders_first?: PlanLine[]; oven_days?: (PlanLine & { day: string })[] }
export const fitHasLines = (fit?: FitSettings): boolean => !!(fit?.orders_first?.length || fit?.oven_days?.length);
/** An order line as the card and the chat name it. */
export const planLineText = (l: PlanLine): string => [l.model, l.so, l.mo].filter(Boolean).join(" / ");
const lineKey = (l: PlanLine): string => `${l.model}|${l.so}|${l.mo}`;

/** The planner's order line a pick names, or why it names none or more than one. The MO is the line's own, or the
 *  short number the screens show for it (a typed MO, lib/domain/mo.ts: "45409" names PF01/MO/45409). */
function lineOf(p: LinePick, lines: readonly PlanLine[]): PlanLine | string {
  const want = (given: string | undefined, has: string) => given === undefined || given.trim().toUpperCase() === has.trim().toUpperCase();
  const mos = [normMo(p.mo), typedMo(p.mo)];
  const hit = new Map<string, PlanLine>();
  for (const l of lines) if (mos.includes(normMo(l.mo)) && want(p.model, l.model) && want(p.so, l.so)) hit.set(lineKey(l), { model: l.model, so: l.so, mo: l.mo });
  const [one, ...more] = hit.values();
  const name = `MO ${p.mo.trim() || "(none)"}`;
  if (!one) return `${name} is not an order line of this week's demand or of the planning backlog.`;
  return more.length ? `${name} is on ${more.length + 1} order lines (${[one, ...more].map(planLineText).join("; ")}): name its model or SO too.` : one;
}

/** A run's `fit` for the planner: the settings made explicit with Fit the nesting, nothing with any other method
 *  (the planner takes them with that method only). `lines` = the planner's own order lines (the demand's and the
 *  backlog's), read only when the person named any: each pick becomes the one line it names, or the answer is why not
 *  (no such line, more than one, a line twice). */
export function fitBody(planMethod: string | null | undefined, fit?: FitSettings, lines: readonly PlanLine[] = []): { fit?: FitRun } | string {
  if (planMethod !== "fit_nesting") return {};
  const { orders_first = [], oven_days = [], ...figures } = fit ?? {};
  const found = (picks: LinePick[], what: string): PlanLine[] | string => {      // the line of each pick, in the picks' order
    const out = new Map<string, PlanLine>();
    for (const pick of picks) {
      const line = lineOf(pick, lines);
      if (typeof line === "string") return line;
      if (out.has(lineKey(line))) return `${planLineText(line)} is listed twice in ${what}.`;
      out.set(lineKey(line), line);
    }
    return [...out.values()];
  };
  const first = found(orders_first, "the orders first"), days = found(oven_days, "the oven days for this plan");
  if (typeof first === "string") return first;
  if (typeof days === "string") return days;
  return { fit: {
    ...FIT_DEFAULTS, ...figures,
    ...(first.length ? { orders_first: first } : {}),
    ...(days.length ? { oven_days: days.map((l, i) => ({ ...l, day: oven_days[i].day })) } : {}),
  } };
}
/** Why a run's `fit` is refused, or null: the settings go with Fit the nesting only. */
export const fitRefusal = (planMethod: string | null | undefined, fit?: FitSettings): string | null =>
  (fit && planMethod !== "fit_nesting" ? "Sheets a day, the program change time, orders first and typed oven days go with the plan method fit_nesting only." : null);
/** The assemblies the cutting plan schedules (engine ASSY) — the four sheet items. */
export const PLAN_ASSY = SHEET_ITEMS;

export const PLAN_METHOD_LABEL: Readonly<Record<string, string>> = {
  as_file: "As file (oven order)", by_model: "By model", complete_sets: "Complete sets first", least_scrap: "Least scrap",
  fit_nesting: "Fit the nesting (sheets a day)",
};
export const NEST_METHOD_LABEL: Readonly<Record<NestMethod, string>> = {
  operator: "Operator", repeat_fill: "Repeat + fill gaps (default)", hybrid: "Full mixed hybrid", auto: "Auto",
};

export interface PlanDay {
  day: string;
  date: string;
  sets?: number;
  units?: Partial<Record<string, number>>;
  complete_sets?: number;
  issued?: number;
  net?: number;
  blocks?: number;
  waste?: number;
  late_units?: number;
  capacity?: Partial<Record<string, number>>;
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
  overflow_units?: Partial<Record<string, number>>;
  [k: string]: unknown;
}

/** One plan method's row of the planner's comparison (compare_status). */
export interface CompareRow {
  plan_method: string;
  running?: boolean;
  kpis?: PlanKpis;
  per_day?: PlanDay[];
  nest?: Record<string, { sheets?: number; scrap_pct?: number; programs?: number }> | null;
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
type Unranked = Omit<Combo, "rank">;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const sumOf = (o: Partial<Record<string, number>> | undefined) => Object.values(o ?? {}).reduce<number>((s, v) => s + (num(v) ?? 0), 0);

/** The days of a week plan inside its week (date ≤ week_end); all days when the week end is not known. */
export function weekDays(days: readonly PlanDay[], weekEnd: string | null | undefined): readonly PlanDay[] {
  return weekEnd ? days.filter((d) => d.date <= weekEnd) : days;
}

/** The plant's order of preference (Beda's rules), first rule first: no late,
 *  the most complete sets in the week, nothing carried over, then the fewest
 *  sheets and programs, then the earliest finish. One table: the sort, the
 *  reason a winner wins and the rule's wording all read it. */
const RULES: readonly { key: "late_units" | "week_complete_sets" | "overflow_units" | "sheets" | "programs" | "avg_set_day"; more: boolean; says: string }[] = [
  { key: "late_units", more: false, says: "fewer late units" },
  { key: "week_complete_sets", more: true, says: "more complete sets in the week" },
  { key: "overflow_units", more: false, says: "fewer units carried past the week" },
  { key: "sheets", more: false, says: "fewer sheets" },
  { key: "programs", more: false, says: "fewer cutting programs" },
  { key: "avg_set_day", more: false, says: "sets finished earlier in the week (average set day)" },
];
export const RANKING_RULE = RULES.map((r) => r.says).join(", then ");

/** a before b (< 0) by one rule; a missing figure goes last. */
function byRule(r: (typeof RULES)[number], a: Unranked, b: Unranked): number {
  const x = a[r.key];
  const y = b[r.key];
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  return r.more ? y - x : x - y;
}

const nestOrder = (m: NestMethod | null) => (m === null ? NEST_METHODS.length : NEST_METHODS.indexOf(m));

function compareCombos(a: Unranked, b: Unranked): number {
  for (const r of RULES) {
    const d = byRule(r, a, b);
    if (d) return d;
  }
  // a full tie: the engine's method order, so the same results rank the same
  return PLAN_METHODS.indexOf(a.plan_method) - PLAN_METHODS.indexOf(b.plan_method) || nestOrder(a.nest_method) - nestOrder(b.nest_method);
}

/** Every finished plan method x nesting method of a comparison, best first. */
export function rankCombos(rows: readonly CompareRow[]): Combo[] {
  const out: Unranked[] = [];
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

/** Why the best combination wins over the next one: the first rule that tells them apart. */
export function whyFirst(best: Combo, next: Combo | undefined): string {
  if (!next) return "the only combination that finished";
  const r = RULES.find((x) => byRule(x, best, next) !== 0);
  return r ? `${r.says} (${best[r.key] ?? "?"} vs ${next[r.key] ?? "?"})` : "a tie on every measure — the engine's method order decides";
}

/** A plan's release check passed in full (every item PASS, the RELEASE line OK) — the only plan the chat offers to accept (Beda, 04-12 Q12). */
export function releasePasses(check: { passed?: number; total?: number; verdict?: string | null } | null | undefined): boolean {
  const v = check?.verdict ?? "";
  return !!check && (check.total ?? 0) > 0 && check.passed === check.total && /\bOK\b/.test(v) && !v.includes("BLOCKED");
}

/** The engine's label of an ISO date ("2026-12-06" → "06-Dec Sun"), as plan sheets and per_day name days. */
export function engineDayLabel(iso: string): string | null {
  const d = parseISODate(iso);
  if (!d) return null;
  return `${String(d.getUTCDate()).padStart(2, "0")}-${MONTH_SHORT[d.getUTCMonth()]} ${WEEKDAY_SHORT[d.getUTCDay()]}`;
}

/** One day of a plan, asked by its ISO date ("2026-12-06") or the engine's label ("06-Dec Sun", any case). */
export function pickDay<T extends { day: string; date?: string }>(days: readonly T[], asked: string): T | null {
  const want = asked.trim();
  const label = (engineDayLabel(want) ?? want).toLowerCase();
  return days.find((d) => d.date === want || d.day.toLowerCase() === label) ?? null;
}

/** The planner's default first day: the working day after today (Friday is off). */
export function nextWorkDayISO(todayISO: string): string {
  const today = dayNumber(parseISODate(todayISO) ?? factoryToday());
  const next = toISODate(dateFromDayNumber(today + 1));
  return isFridayISO(next) ? toISODate(dateFromDayNumber(today + 2)) : next;
}

/** A what-if's base and scenario, side by side: each KPI that changed. */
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
