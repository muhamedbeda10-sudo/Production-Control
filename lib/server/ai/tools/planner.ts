import "server-only";
import type { IssueRow } from "@/lib/domain/plateNeed";
import { planner, plannerAccepted, plannerPost, plannerReplan } from "@/lib/server/plannerApi";
import { plannerHref } from "@/lib/domain/planning";
import {
  FIT_DEFAULTS, FIT_LIMITS, FIT_MAX_LINES, fitBody, fitHasLines, fitRefusal, NEST_METHOD_LABEL, PLAN_ASSY, PLAN_METHODS, PLAN_METHOD_LABEL, RANKING_RULE, LEAD_DAYS, nextWorkDayISO, pickDay, rankPlans,
  weekDays, whatIfDelta, whyFirst, type CompareRow, type FitRun, type FitSettings, type PlanDay, type PlanKpis, type PlanLine,
} from "@/lib/domain/plannerAdvice";
import type { JsonSchema, ObjectSchema } from "@/lib/domain/aiInput";
import type { ReadResult, ReadTool, ToolCtx } from "./types";
import { capped, guarded, json } from "./result";

// The planner (the cutting-planning app beside this one) for the assistant:
// its plans, one day of a week plan, the backlog, a plan's capacity, nesting
// and actual cuts — and its RUNS: every plan method against every nesting
// method on the week's demand, and a what-if against the plan. A run writes
// only the planner's own work folders (97_App/data/sims, compares): nothing
// in the library, the plans folder or this app's data — so it needs no
// confirmation. Building or accepting a real plan is a card the person
// approves (./plannerActions.ts).
// Every tool is on the Planning screen: a person without it has none of them.

const TABS = ["planning"] as const;
const PLANS = plannerHref("/planning/");
const planLink = (path: string) => plannerHref(`/planning/plans/view/?path=${encodeURIComponent(path)}`);
/** A waiting run is asked about after 3 s, then less often (up to every 15 s); one question waits 8 minutes at most. */
const POLL_FIRST_MS = 3_000;
const POLL_MAX_MS = 15_000;
const WAIT_MAX_MS = 8 * 60_000;

/** A planner tool's run: the planner down or refusing is a result in words. */
export const guardedPlanner = <I>(run: ReadTool<I>["run"]) => guarded(run, "planner");

const DAY = { type: "string", maxLength: 20, description: "One day of the plan: its date YYYY-MM-DD (or the plan's day label, e.g. 06-Dec Sun). A day is a slice of the WEEK plan, never a plan built for that day alone. Turn tomorrow, yesterday or a weekday into its date first." } as const;
const UNITS: Record<string, JsonSchema> = Object.fromEntries(PLAN_ASSY.map((a) => [a, { type: "integer", minimum: 0, maximum: 500 }]));
export const RUN_PROPS = {
  start_date: { type: "string", format: "date", description: "The plan's first cutting day (not a Friday). Default: the next working day." },
  first: { type: "array", maxItems: 30, items: { type: "string", maxLength: 40 }, description: "Models (BOMs) to put first, in order. Default none." },
  lead_days: { type: "integer", minimum: 0, maximum: 10, description: "Cutting due = oven day minus these days. Default 4 (the plant's rule)." },
  per_day_units: { type: "object", additionalProperties: false, properties: { default: { type: "integer", minimum: 1, maximum: 200 }, ...UNITS }, description: "Complete units of each assembly per day. Default 30 each (the plant's only day capacity); change it only when asked." },
  day: DAY,
} as const;

export interface RunInput { start_date?: string; first?: string[]; lead_days?: number; per_day_units?: Record<string, number>; day?: string }
/** ADR 0069 an order line as the person names it: its MO, and the model or SO only when the MO alone is not one line. */
const LINE_PROPS = {
  mo: { type: "string", maxLength: 40, description: "The order's MO as the weekly sheet or the planning backlog has it (the short number the person says, 45409, is enough)." },
  model: { type: "string", maxLength: 40, description: "Its model (BoM): only when the MO alone is on more than one order line." },
  so: { type: "string", maxLength: 40, description: "Its SO: only when the MO alone is on more than one order line." },
} as const;
/** ADR 0067 the settings of the plan method Fit the nesting, typed by the person (never a figure of the assistant's own);
 *  ADR 0069 the plan's own inputs on its order lines: the orders first and the oven days typed for this plan. */
export const FIT_PROP = {
  type: "object", additionalProperties: false,
  description: `Only with plan_method fit_nesting: its settings. Give a figure only when the person names it; without it the planner's own apply (${FIT_DEFAULTS.sheets_per_day} sheets a day, ${FIT_DEFAULTS.change_min} minutes a program change). orders_first and oven_days are this plan's own inputs: only the orders and days the person names, never a pick of yours.`,
  properties: {
    sheets_per_day: { type: "integer", minimum: FIT_LIMITS.sheets_per_day[0], maximum: FIT_LIMITS.sheets_per_day[1], description: "The net sheets a day may hold." },
    change_min: { type: "number", minimum: FIT_LIMITS.change_min[0], maximum: FIT_LIMITS.change_min[1], description: "Minutes to change a program (information only: programs x minutes per day)." },
    orders_first: {
      type: "array", maxItems: FIT_MAX_LINES, description: "The orders this plan cuts FIRST: before everything else, the backlog too, in this order.",
      items: { type: "object", additionalProperties: false, required: ["mo"], properties: LINE_PROPS },
    },
    oven_days: {
      type: "array", maxItems: FIT_MAX_LINES, description: "An oven loading day the person types for an order, for THIS plan only: its cutting is due that day less the lead days, in place of the weekly sheet's days of that order. The weekly sheet and the Plan Tracker do not change.",
      items: { type: "object", additionalProperties: false, required: ["mo", "day"], properties: { ...LINE_PROPS, day: { type: "string", format: "date" } } },
    },
  },
} as const;

export interface Busy { sim?: boolean; compare?: boolean; run?: boolean }

/** The week's demand from Orders, as the planner's weekly-plan workbook (the same plan = the same file). */
export async function weekDemand(signal?: AbortSignal): Promise<string> {
  const d = await plannerPost<{ id: string }>("/api/demand/main-app", {}, { timeoutMs: 60_000, signal });
  return d.id;
}

/** ADR 0069 a run's `fit` for the planner (fitBody), or why it is refused. The orders the person named are found among
 *  the planner's own order lines: the demand's and the backlog's its build adds, read only when any is named. */
export async function fitFor(input: { plan_method?: string | null; fit?: FitSettings }, demandId: string, signal?: AbortSignal): Promise<{ fit?: FitRun } | string> {
  if (input.plan_method !== "fit_nesting" || !fitHasLines(input.fit)) return fitBody(input.plan_method, input.fit);
  const [demand, backlog] = await Promise.all([
    planner<{ lines?: PlanLine[] }>(`/api/demand/preview?id=${encodeURIComponent(demandId)}`, { signal }),
    planner<{ rows?: PlanLine[] }>("/api/backlog", { signal }),
  ]);
  return fitBody(input.plan_method, input.fit, [...(demand.lines ?? []), ...(backlog.rows ?? [])]);
}

/** The planner runs one comparison or preview at a time: what runs now, in words, or null. */
function runningText(b: Busy): string | null {
  if (b.compare) return "A comparison of the plan methods is running on the planner. Read it with get_compare_result, or try again in a minute.";
  if (b.sim) return "A plan preview is running on the planner. Read it with get_plan_preview_result, or try again in a minute.";
  return null;
}

/** Whether a running comparison was started with these inputs (its sched_params). */
function sameRun(params: Record<string, unknown> | null | undefined, body: ReturnType<typeof runBody>): boolean {
  if (!params) return false;
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return params.start_date === body.start_date
    && same(params.priority_first ?? [], body.first)
    && Number(params.lead_days ?? LEAD_DAYS) === body.lead_days
    && same(params.per_day_units, body.per_day_units);
}

/** A run's inputs, with the planner's defaults made explicit. */
export function runBody(input: RunInput, ctx: ToolCtx) {
  return {
    start_date: input.start_date ?? nextWorkDayISO(ctx.todayISO),
    first: input.first ?? [],
    lead_days: input.lead_days ?? LEAD_DAYS,
    per_day_units: input.per_day_units ?? null,
  };
}

/** A pause that a stopped question ends early; its listener goes with it. */
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  const done = () => {
    clearTimeout(t);
    signal?.removeEventListener("abort", done);
    resolve();
  };
  const t = setTimeout(done, ms);
  signal?.addEventListener("abort", done, { once: true });
});

/** Wait while `going` says the planner's work is still going, until the question must answer or the longest wait
 *  passes; the caller then reads the work's result once. */
export async function waitWhile(going: () => Promise<boolean>, ctx: ToolCtx): Promise<void> {
  const until = Math.min(Date.now() + WAIT_MAX_MS, ctx.deadline ?? Infinity);
  for (let pause = POLL_FIRST_MS; Date.now() + pause < until && !ctx.signal?.aborted; pause = Math.min(POLL_MAX_MS, pause * 1.5)) {
    await sleep(pause, ctx.signal);
    if (ctx.signal?.aborted || !(await going())) return;
  }
}

/** The run of this kind is going on the planner (its light /api/busy). */
const busyWith = (kind: "sim" | "compare", ctx: ToolCtx) => async () => !!(await planner<Busy>("/api/busy", { signal: ctx.signal }))[kind];

/** One day of a week plan, as the tools show it. */
const dayView = (d: PlanDay) => ({ day: d.day, date: d.date, complete_sets: d.complete_sets, units: d.units, sheets: d.issued, waste: d.waste, late_units: d.late_units, capacity: d.capacity });
const dayRow = (d: PlanDay) => ({ day: d.day, date: d.date, complete_sets: d.complete_sets, units: d.units, sheets: d.issued, late_units: d.late_units });

// ---------------------------------------------------------------- comparison

interface CompareStatus { compare_id: string | null; running: boolean; rows: CompareRow[]; params?: { start_date?: string; per_day_units?: unknown; lead_days?: number; priority_first?: string[] } | null }

/** What the model gets of a comparison: the plan methods ranked, each plan method's week, and the day asked for. */
function compareText(s: CompareStatus, day?: string): ReadResult {
  if (!s.compare_id) return { ok: false, text: "No comparison has been run yet." };
  if (s.running) {
    const done = s.rows.filter((r) => !r.running).map((r) => r.plan_method);
    return json({ compare_id: s.compare_id, running: true, finished_methods: done, note: "Still running on the planner. Read it again with get_compare_result in a minute; do not start another." });
  }
  const ranked = rankPlans(s.rows);
  const errors = s.rows.filter((r) => r.error).map((r) => ({ plan_method: r.plan_method, error: String(r.error).slice(-400) }));
  if (ranked.length === 0) return { ok: false, text: `The comparison ${s.compare_id} finished without a result: ${JSON.stringify(errors)}` };
  const methods = s.rows.filter((r) => r.kpis).map((r) => {
    const k = r.kpis as PlanKpis;
    const days = r.per_day ?? [];
    const one = day ? pickDay(days, day) : null;
    return {
      plan_method: r.plan_method,
      label: PLAN_METHOD_LABEL[r.plan_method] ?? r.plan_method,
      week_end: k.week_end ?? null, fits_in_week: k.fits_in_week ?? null,
      days: k.days, late_units: k.late_units ?? 0, max_late_days: k.max_late_days ?? 0,
      overflow_units: k.overflow_units ?? {}, scheduler_sheets_estimate: k.issued, waste_sheets: k.waste,
      per_day: weekDays(days, k.week_end).map(dayRow),
      ...(day ? { day: one ? dayView(one) : `no cutting on ${day} in this plan` } : {}),
    };
  });
  return json({
    compare_id: s.compare_id,
    inputs: s.params ? { start_date: s.params.start_date, lead_days: s.params.lead_days, per_day_units: s.params.per_day_units ?? "30 of each assembly" } : null,
    best: { ...ranked[0], why: whyFirst(ranked[0], ranked[1]) },
    ranking_rule: RANKING_RULE,
    ranking: ranked.map((c) => ({ ...c, nest_label: c.sheets === null ? "nesting preview did not run" : NEST_METHOD_LABEL })),
    methods,
    ...(errors.length ? { failed: errors } : {}),
    note: `Sheets, scrap and programs are the planner's rough nesting of each plan (${NEST_METHOD_LABEL}), good for ranking; the exact nesting is made by Generate nesting on the built plan and may differ by a few sheets.`,
  }, [{ label: "Plans", href: PLANS }]);
}

interface CompareInput extends RunInput { wait?: boolean }

export const comparePlanMethods: ReadTool<CompareInput> = {
  kind: "read", serial: true, name: "compare_plan_methods", title: "Comparing the plan methods",
  status: () => "Running both plan methods on the planner",
  tabs: TABS,
  description: `RUNS the planner on this week's demand (from Orders) once per plan method — by_model (the one way to plan) and fit_nesting (the opt-in method, at the planner's own sheets a day; another figure: preview_plan with fit) — each with its rough nesting (${NEST_METHOD_LABEL}, the one way to nest), ranked by the plant's rules (no late, most complete sets in the week, least carried over, fewest sheets, fewest programs). Use it for 'which plan / method is best, cheapest, fewest sheets, fewest late this week'. Optional day = that day's slice of each method's week plan. Writes nothing to the plans or the library (the planner's comparison folder only). Takes about one to a few minutes; when it is still running at the end it returns its id: read it with get_compare_result.`,
  schema: { type: "object", additionalProperties: false, properties: { ...RUN_PROPS, wait: { type: "boolean", description: "false = start it and return at once. Default true (wait for the result)." } } } as ObjectSchema,
  run: guardedPlanner(async (input, ctx) => {
    const signal = ctx.signal;
    const [now, busy] = await Promise.all([planner<CompareStatus>("/api/compare/status", { signal }), planner<Busy>("/api/busy", { signal })]);
    const body = runBody(input, ctx);
    let id: string;
    // a comparison already running on the same inputs is this one; any other run waits
    if (now.running && now.compare_id && sameRun(now.params, body)) id = now.compare_id;
    else {
      const other = runningText(busy);
      if (other) return { ok: false, text: other };
      id = (await plannerPost<{ compare_id: string }>("/api/compare/start", { ...body, demand_id: await weekDemand(signal) }, { timeoutMs: 120_000, signal })).compare_id;
    }
    if (input.wait !== false) await waitWhile(busyWith("compare", ctx), ctx);
    return compareText(await planner<CompareStatus>(`/api/compare/status?id=${encodeURIComponent(id)}`, { signal }), input.day);
  }),
};

export const getCompareResult: ReadTool<{ compare_id?: string; day?: string }> = {
  kind: "read", name: "get_compare_result", title: "Reading the plan methods' comparison",
  tabs: TABS,
  description: "The result of a plan methods comparison (compare_plan_methods): the ranking, each method's week and the day asked for. Without compare_id, the latest. Reads it once, without waiting: a run still going says so.",
  schema: { type: "object", additionalProperties: false, properties: { compare_id: { type: "string", pattern: "^C[0-9-]{8,20}$" }, day: DAY } },
  run: guardedPlanner(async (input, ctx) => compareText(await planner<CompareStatus>(`/api/compare/status${input.compare_id ? `?id=${encodeURIComponent(input.compare_id)}` : ""}`, { signal: ctx.signal }), input.day)),
};

// ---------------------------------------------------------------- one method, what-if

interface SimReport {
  kpis?: PlanKpis; per_day?: PlanDay[]; sets_plan?: { model: string; day: string; sets: number }[]; late?: { day?: string }[]; overflow?: unknown[]; laser_down?: { windows?: unknown[]; closed?: Record<string, number[]> } | null;
  /** a Fit-the-nesting plan's own block; picks = its own inputs as it cut them and their price (ADR 0069; none = absent) */
  fit?: { picks?: unknown } | null;
}
/** ADR 0056: each laser's day (sheets, pieces, minutes by the #493 time rule; down = left out that day), the rows no laser
 *  up cuts, and the rough nesting when asked. */
type DayRow = { day?: unknown } & Record<string, unknown>;
interface LaserSide { lasers?: { day: string; laser: string; sheets: number; pieces: number; minutes: number; down: boolean }[]; not_cut?: DayRow[]; nest?: { totals?: unknown; by_day?: DayRow[] } }
interface SimLasers { base?: LaserSide; scenario?: LaserSide; notes?: unknown; error?: string }
interface SimStatus {
  sim_id: string | null; running: boolean; error?: string;
  result?: { base?: SimReport; scenario?: SimReport | null; moved?: unknown[]; nest_preview?: { totals?: unknown; method?: string }; lasers?: SimLasers | null; seconds?: number };
  params?: { start_date?: string; plan_method?: string; scenario?: unknown };
}

/** One side's lasers (base or what-if), in short: per day and laser the sheets and hours (a day asked: that day only). */
function lasersOf(side: LaserSide | undefined, day?: string) {
  if (!side) return null;
  const pick = <T extends { day?: unknown }>(rows: T[] | undefined) => (rows ?? []).filter((r) => !day || pickDay([{ day: String(r.day) }], day));
  return {
    per_day: pick(side.lasers).map((r) => ({ day: r.day, laser: r.laser, sheets: r.sheets, pieces: r.pieces, hours: Math.round(r.minutes / 6) / 10, ...(r.down ? { down: true } : {}) })),
    not_cut: pick(side.not_cut),
    ...(side.nest ? { nesting: { totals: side.nest.totals, by_day: pick(side.nest.by_day) } } : {}),
  };
}

/** One plan's week, or one day of it: the days, each day's models (sets), what is late and what spills past the week. */
function weekOf(r: SimReport, day?: string) {
  const k = r.kpis ?? {};
  const days = r.per_day ?? [];
  if (day) {
    const one = pickDay(days, day);
    if (!one) return { day, note: `No cutting on ${day} in this week plan.`, plan_days: days.map((d) => d.day) };
    return {
      ...dayView(one),
      models: (r.sets_plan ?? []).filter((x) => x.day === one.day).sort((a, b) => b.sets - a.sets || a.model.localeCompare(b.model)),
      late: (r.late ?? []).filter((x) => x.day === one.day),
    };
  }
  return {
    kpis: { days: k.days, late_units: k.late_units, max_late_days: k.max_late_days, sheets_estimate: k.issued, waste: k.waste, week_end: k.week_end, fits_in_week: k.fits_in_week, overflow_units: k.overflow_units },
    per_day: weekDays(days, k.week_end).map(dayRow),
    late: r.late ?? [], overflow: r.overflow ?? [],
    ...(r.fit?.picks ? { own_inputs: r.fit.picks } : {}),      // ADR 0069: the orders first, the typed oven days and their price
  };
}

function simText(s: SimStatus, day?: string): ReadResult {
  if (!s.sim_id) return { ok: false, text: "No plan preview has been run yet." };
  if (s.running) return json({ sim_id: s.sim_id, running: true, note: "Still running on the planner. Read it again with get_plan_preview_result in a minute; do not start another." });
  if (!s.result?.base) return { ok: false, text: `The preview ${s.sim_id} failed: ${String(s.error ?? "no result").slice(-600)}` };
  const r = s.result;
  const out: Record<string, unknown> = {
    sim_id: s.sim_id,
    inputs: s.params ? { start_date: s.params.start_date, plan_method: s.params.plan_method, scenario: s.params.scenario ?? null } : null,
    base: weekOf(r.base!, day),
    nesting_preview: r.nest_preview?.totals ?? null,
  };
  if (r.scenario) {
    out.what_if = weekOf(r.scenario, day);
    out.changes = whatIfDelta(r.base!.kpis ?? {}, r.scenario.kpis ?? {});
    out.moved = r.moved ?? [];
    if (r.scenario.laser_down) out.laser_down = r.scenario.laser_down;
  }
  if (r.lasers) {
    out.lasers = r.lasers.error
      ? { error: r.lasers.error }
      : { base: lasersOf(r.lasers.base, day), ...(r.lasers.scenario ? { what_if: lasersOf(r.lasers.scenario, day) } : {}), note: "Hours by each laser's cut parameters and speed setting (#493): provisional, information only, never a limit." };
  }
  out.note = "A preview: nothing is built or saved. Sheets are the scheduler's estimate and the fast nesting preview; the exact nesting comes with Generate nesting on a built plan.";
  return json(out, [{ label: "Plans", href: PLANS }]);
}

interface PreviewInput extends RunInput {
  plan_method?: string;
  fit?: FitSettings;
  scenario?: { urgent?: Record<string, unknown>[]; capacity?: { date: string; units: Record<string, number> }[]; shortage?: { material: string; thk: number; size: string; until: string }[]; laser_down?: { machine: string; from: string; to: string }[] };
  nest?: boolean;
  wait?: boolean;
}

export const previewPlan: ReadTool<PreviewInput> = {
  kind: "read", serial: true, name: "preview_plan", title: "Previewing a week plan",
  status: (i) => (i.scenario ? "Running the what-if on the planner" : "Previewing the week plan on the planner"),
  tabs: TABS,
  description: "RUNS the planner's preview of this week's plan (demand from Orders) with ONE plan method, optionally against a WHAT-IF: urgent orders (model, so, due, units per assembly), a day's capacity (date + units per assembly; 0 = no cutting, e.g. a holiday), a LASER DOWN (plan code, from, to: the sets with a plate no laser up cuts wait, the rest goes to the laser up; ADR 0056) or a material shortage (material, thickness, sheet size, available from). Returns the week (or one day of it: its models and sets), late units, what spills past the week, the nesting preview, each laser's sheets and hours per day (base and what-if), and with a what-if the changes, what moved and the thicknesses closed per date. Use it for 'what would day X hold', 'what if order Y comes urgent', 'what if Bodor 1 is down Tuesday' (laser_down, not capacity), 'what if 2 mm runs out'. Writes nothing to the plans or the library. About a minute.",
  schema: {
    type: "object", additionalProperties: false,
    properties: {
      ...RUN_PROPS,
      plan_method: { type: "string", enum: [...PLAN_METHODS], description: "Default by_model (the planner's default)." },
      fit: FIT_PROP,
      scenario: {
        type: "object", additionalProperties: false,
        properties: {
          urgent: { type: "array", maxItems: 20, items: { type: "object", additionalProperties: false, required: ["model"], properties: { model: { type: "string", maxLength: 40 }, so: { type: "string", maxLength: 40 }, due: { type: "string", format: "date" }, ...UNITS } } },
          capacity: { type: "array", maxItems: 31, items: { type: "object", additionalProperties: false, required: ["date", "units"], properties: { date: { type: "string", format: "date" }, units: { type: "object", additionalProperties: false, properties: UNITS } } } },
          laser_down: { type: "array", maxItems: 10, description: "A laser stopped from a day to a day (both included): its plan code as Plant setup gives it (BOD1 = the 6 kW Bodor, BOD2 = the 3 kW). A set with a plate no laser up cuts waits, whole (ADR 0056).", items: { type: "object", additionalProperties: false, required: ["machine", "from", "to"], properties: { machine: { type: "string", pattern: "^[A-Z][A-Z0-9]{1,9}$" }, from: { type: "string", format: "date" }, to: { type: "string", format: "date" } } } },
          shortage: { type: "array", maxItems: 20, items: { type: "object", additionalProperties: false, required: ["material", "thk", "size", "until"], properties: { material: { type: "string", enum: ["MS HR", "GI", "SS", "Aluzinc"] }, thk: { type: "number", minimum: 0.5, maximum: 50 }, size: { type: "string", enum: ["1500x3000", "1220x2440"] }, until: { type: "string", format: "date" } } } },
        },
      },
      nest: { type: "boolean", description: `true = also nest base and what-if roughly (${NEST_METHOD_LABEL}, rectangles) and give sheets per day and laser. Default false (slower).` },
      wait: { type: "boolean", description: "false = start it and return at once. Default true." },
    },
  } as ObjectSchema,
  run: guardedPlanner(async (input, ctx) => {
    const signal = ctx.signal;
    const wrong = fitRefusal(input.plan_method, input.fit);
    if (wrong) return { ok: false, text: wrong };
    const other = runningText(await planner<Busy>("/api/busy", { signal }));
    if (other) return { ok: false, text: other };
    const urgent = input.scenario?.urgent?.map((u) => ({ ...u, so: (u.so as string | undefined) || "URGENT" }));
    const scenario = input.scenario ? { urgent: urgent ?? [], capacity: input.scenario.capacity ?? [], shortage: input.scenario.shortage ?? [], laser_down: input.scenario.laser_down ?? [] } : null;
    const demand_id = await weekDemand(signal);
    const fit = await fitFor(input, demand_id, signal);
    if (typeof fit === "string") return { ok: false, text: fit };
    const body = { ...runBody(input, ctx), demand_id, plan_method: input.plan_method ?? null, ...fit, scenario, nest: !!input.nest };
    const { sim_id } = await plannerPost<{ sim_id: string }>("/api/sim/start", body, { timeoutMs: 120_000, signal });
    if (input.wait !== false) await waitWhile(busyWith("sim", ctx), ctx);
    return simText(await planner<SimStatus>(`/api/sim/status?id=${encodeURIComponent(sim_id)}`, { signal }), input.day);
  }),
};

export const getPlanPreviewResult: ReadTool<{ sim_id?: string; day?: string }> = {
  kind: "read", name: "get_plan_preview_result", title: "Reading the plan preview",
  tabs: TABS,
  description: "The result of a week-plan preview or what-if (preview_plan): the week or one day of it, late, overflow, nesting preview, and the what-if's changes. Without sim_id, the latest.",
  schema: { type: "object", additionalProperties: false, properties: { sim_id: { type: "string", pattern: "^S[0-9-]{8,20}$" }, day: DAY } },
  run: guardedPlanner(async (input, ctx) => simText(await planner<SimStatus>(`/api/sim/status${input.sim_id ? `?id=${encodeURIComponent(input.sim_id)}` : ""}`, { signal: ctx.signal }), input.day)),
};

// ---------------------------------------------------------------- built plans

export interface PlanListRow { name: string; path: string; mtime: number; app_run?: boolean; check?: { passed?: number; total?: number; verdict?: string | null } }

export const getPlannerPlans: ReadTool<{ limit?: number }> = {
  kind: "read", cacheable: true, name: "get_planner_plans", title: "Listing the built plans",
  tabs: TABS,
  description: "The cutting plans built in the planner, newest first: name, path (what the other plan tools take), when built, release check (passed/total, verdict), whether accepted (its units are the open demand being cut; null = the planner did not say), and what the planner is running now. Use before reading a plan, or for 'which plans do we have / which is accepted'.",
  schema: { type: "object", additionalProperties: false, properties: { limit: { type: "integer", minimum: 1, maximum: 30 } } },
  run: guardedPlanner(async (input, ctx) => {
    const [list, busy] = await Promise.all([planner<PlanListRow[]>("/api/plans", { signal: ctx.signal }), planner<Busy>("/api/busy", { signal: ctx.signal }).catch(() => null)]);
    const rows = list.slice(0, input.limit ?? 12);
    // the listing has no "accepted": each listed plan is asked (null: the planner did not say)
    const accepted = await Promise.all(rows.map((p) => plannerAccepted(p.path)));
    return json({
      running_now: busy,
      plans: rows.map((p, i) => ({ name: p.name, path: p.path, built: Number.isFinite(p.mtime) ? new Date(p.mtime * 1000).toISOString() : null, app_built: !!p.app_run, release_check: p.check ? `${p.check.passed ?? 0}/${p.check.total ?? 0}` : null, verdict: p.check?.verdict ?? null, accepted: accepted[i] })),
      total: list.length,
    }, [{ label: "Plans", href: PLANS }, ...rows.slice(0, 5).map((p) => ({ label: p.name, href: planLink(p.path) }))]);
  }),
};

interface PlanData {
  path: string; name: string; title?: string; days: string[]; models: string[];
  finished: ({ day: string; model: string; sets: number } & Partial<Record<string, number>>)[];
  issue: Record<string, IssueRow[]>;
  check?: { items?: { n: number; status: string; text: string }[]; verdict?: string | null; passed?: number; total?: number };
}

export const PATH = { type: "string", minLength: 5, maxLength: 400, description: "The plan's path, as get_planner_plans lists it." } as const;

export const getPlannerPlan: ReadTool<{ path: string; day?: string }> = {
  kind: "read", cacheable: true, name: "get_planner_plan", title: "Reading a built plan",
  tabs: TABS,
  description: "One built cutting plan: its days with complete sets and sheets issued per day, the release check (failed items named), and with day = that day of the plan: the models with their sets and units per assembly, and the sheets per machine, material, thickness and size. Use for 'what does plan X cut on Sunday', 'what did yesterday's plan hold'.",
  schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH, day: DAY } },
  run: guardedPlanner(async (input, ctx) => {
    const p = await planner<PlanData>(`/api/plan?path=${encodeURIComponent(input.path)}`, { timeoutMs: 120_000, signal: ctx.signal });
    const total = (d: string) => p.issue[d]?.find((r) => r.machine === "Total") ?? null;
    const check = { verdict: p.check?.verdict ?? null, passed: p.check?.passed, total: p.check?.total, failed: (p.check?.items ?? []).filter((i) => i.status !== "PASS").map((i) => `${i.n}. ${i.status}: ${i.text}`).slice(0, 15) };
    const link = [{ label: p.name, href: planLink(p.path) }];
    if (input.day) {
      const d = pickDay(p.days.map((day) => ({ day })), input.day)?.day;
      if (!d) return { ok: false, text: `The plan has no day ${input.day}. Its days: ${p.days.join(", ")}` };
      const models = p.finished.filter((f) => f.day === d).map((f) => ({ model: f.model, sets: f.sets, ...Object.fromEntries(PLAN_ASSY.map((a) => [a, f[a] ?? 0])) }));
      return json({ plan: p.name, day: d, complete_sets: models.reduce((s, m) => s + m.sets, 0), models, sheets: (p.issue[d] ?? []).filter((r) => r.machine !== "Total"), sheets_total: total(d), release_check: check }, link);
    }
    const sets = new Map<string, number>();
    for (const f of p.finished) sets.set(f.day, (sets.get(f.day) ?? 0) + f.sets);
    const days = p.days.map((d) => {
      const t = total(d);
      return { day: d, complete_sets: sets.get(d) ?? 0, sheets_issued: t?.issue ?? null, sheets_net: t?.net ?? null };
    });
    return json({ plan: p.name, title: p.title, models: p.models.length, days, release_check: check }, link);
  }),
};

function passThrough(name: string, title: string, description: string, url: (path: string) => string, pick?: (o: Record<string, unknown>) => unknown): ReadTool<{ path: string }> {
  return {
    kind: "read", cacheable: true, name, title, tabs: TABS, description,
    schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH } },
    run: guardedPlanner(async (input, ctx) => {
      const o = await planner<Record<string, unknown>>(url(input.path), { timeoutMs: 120_000, signal: ctx.signal });
      return json(pick ? pick(o) : o, [{ label: "Plan", href: planLink(input.path) }]);
    }),
  };
}

export const getPlanCapacity = passThrough(
  "get_plan_capacity", "Reading a plan's machine load",
  "A built plan's capacity: the library's machines against the plan's load per day (hours / sheets per machine), and what overflows the week. Use for 'is the plan feasible', 'which machine is loaded', 'what spills over'.",
  (p) => `/api/plan/capacity?path=${encodeURIComponent(p)}`,
);

export const getPlanNesting = passThrough(
  "get_plan_nesting", "Reading a plan's nesting preview",
  "A built plan's nesting preview: totals (sheets, scrap %, programs, the expected gap to the final nest) and per day the expected sheets per machine, material, thickness and size. Use for 'how many sheets', 'how much scrap' of a built plan.",
  (p) => `/api/plan/nest_preview?path=${encodeURIComponent(p)}`,
  (o) => ({ available: o.available, totals: o.totals, days: o.days, gap: o.gap ?? o.expected_gap ?? null, blocks: o.blocks, warnings: o.warnings }),
);

export const getPlanNestUse = passThrough(
  "get_plan_nest_use", "Reading a nested plan's use of the plate",
  "A NESTED plan's real nesting (not the preview): its totals (sheets issued and drawn, use of the drawn and issued sheets) and its use per material, thickness and sheet size beside the operator's own average for the same sheet (kpis: use % of all drawn sheets, compared_use_pct = use of the sheets he has nested too, operator %, difference in points over those, weak sheets = sheets used under the low-use limit, programs; the last row 'all'; operator null = he never nested that sheet). Empty kpis = nested before the use figures were kept. Use for 'is this nesting as good as the operator's', 'which thickness wastes plate'.",
  (p) => `/api/nesting?path=${encodeURIComponent(p)}`,
  (o) => ({ available: o.available, reason: o.reason, engine: o.engine, total: o.total, kpis: o.kpis, warnings: o.warnings }),
);

export const getPlanActuals = passThrough(
  "get_plan_actuals", "Reading a plan's actual cuts",
  "An ACCEPTED plan's rows (model, SO, MO, assembly): units planned, units in the workshop file, units actually cut (from the Machine plan), and the totals per assembly — what is still open (the backlog it leaves). Use for 'plan against actual', 'what did we not cut of plan X'.",
  (p) => `/api/plan/actuals?path=${encodeURIComponent(p)}`,
);

/** The changed order lines a re-plan's read lists, in the planner's order (the lines that end later first); the rest
 *  are counted (`more`) and in its totals. */
const REPLAN_LINES = 40;

export const getPlanReplan: ReadTool<{ path: string }> = {
  kind: "read", cacheable: true, name: "get_plan_replan", title: "Reading a plan's re-plan",
  access: "planning.plan",
  description: "The re-plan side of a built plan (ADR 0072): whether it can be planned again now from the recorded production (ok; only an ACCEPTED plan of the method Fit the nesting, offer) with the day it keeps (frozen_day: the day being cut, or its next day), the re-plan's first day and the units it would take by the cuts last read, else the reason; the accepted re-plan that took its later days over (replaced_by, kept_until); and for a plan that is itself a re-plan (of): the plan it plans again and what moved against that plan's later days — the units per day before / after, the order lines whose days or units changed (change: more = units not cut planned again, fewer = units cut ahead left out, else sooner / later by the day the line ends; ends = sooner / later / same, the day the line ends whatever its units; lines.rows = the first 40, the lines that end later first, lines.more = how many are not listed) and their totals (sooner / later count every changed line by ends). Use for 'can we re-plan the rest of the week', 'what did the re-plan move', before propose_replan_plan and before accepting a re-plan.",
  schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH } },
  run: guardedPlanner(async (input, ctx) => {
    const r = await plannerReplan(input.path, ctx.signal);
    const mv = r.of?.moved;
    return json({ ...r, of: r.of && { ...r.of, moved: mv && { ...mv, lines: capped(mv.lines, (l) => l, REPLAN_LINES) } } }, [{ label: "Plan", href: planLink(input.path) }]);
  }),
};

export const getPlannerBacklog: ReadTool<Record<string, never>> = {
  kind: "read", cacheable: true, name: "get_planner_backlog", title: "Reading the planning backlog",
  tabs: TABS,
  description: "The planning backlog: open units of accepted plans that were not cut (per plan and assembly, oldest due), each row, and accepted plans still waiting for their actual cuts (no new plan can be built until those are in). The backlog is cut first in the next plan; cut_pcs (per row and in all) = the pieces of those open units already cut (the cutting papers beyond the complete units, an older plan's nesting), which the next plan leaves out.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guardedPlanner(async (_input, ctx) => json(await planner<Record<string, unknown>>("/api/backlog", { signal: ctx.signal }), [{ label: "Plans", href: PLANS }])),
};

// ---------------------------------------------------------------- batch sizes of a built plan (D211)

interface BatchModel { model: string; units: number; best_k: number; picked?: number | null; used_k?: number | null; options: Record<string, unknown>[]; today?: Record<string, unknown> }
interface BatchStudy { available: boolean; models?: BatchModel[]; split?: unknown[]; nested?: boolean }

/** A built plan's batch study: per model the batch sizes it could take (available false: it has none). */
export const readBatchStudy = (path: string, signal?: AbortSignal) => planner<BatchStudy>(`/api/plan/batch?path=${encodeURIComponent(path)}`, { timeoutMs: 60_000, signal });
export const NO_BATCH_STUDY = "This plan has no batch study (it was built before D211 or by another flow): build it again to get one.";

export const getPlanBatchOptions: ReadTool<{ path: string; model?: string }> = {
  kind: "read", cacheable: true, name: "get_plan_batch_options", title: "Reading a plan's batch sizes",
  access: "planning.plan",
  description: "A built plan's batch study (D211): per model the batch sizes (units cut as one kit) it could take, each with its sheets, utilisation, scrap and programs, the best one, the one the plan was built with and the person's pick; and what could not go on one day. Use for 'which kit size for model X', 'why is this model cut in batches of N'. To change them, propose_batch_sizes.",
  schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH, model: { type: "string", maxLength: 40, description: "Only this model." } } },
  run: guardedPlanner(async (input, ctx) => {
    const b = await readBatchStudy(input.path, ctx.signal);
    if (!b.available) return { ok: false, text: NO_BATCH_STUDY };
    const models = (b.models ?? []).filter((m) => !input.model || m.model.toLowerCase() === input.model.toLowerCase());
    if (!models.length) return { ok: false, text: `${input.model} is not a model of this plan.` };
    return json({ models, split: b.split ?? [], nested: !!b.nested }, [{ label: "Plan", href: planLink(input.path) }]);
  }),
};

export const PLANNER_TOOLS = [
  comparePlanMethods, getCompareResult, previewPlan, getPlanPreviewResult,
  getPlannerPlans, getPlannerPlan, getPlanCapacity, getPlanNesting, getPlanNestUse, getPlanActuals, getPlanReplan, getPlannerBacklog, getPlanBatchOptions,
] as const;
