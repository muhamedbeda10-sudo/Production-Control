import "server-only";
import { planner, plannerPost } from "@/lib/server/plannerApi";
import { userMessage } from "@/lib/server/errors";
import {
  NEST_METHODS, NEST_METHOD_LABEL, PLAN_ASSY, PLAN_METHODS, PLAN_METHOD_LABEL, engineDayLabel, nextWorkDayISO, pickDay, rankCombos,
  weekDays, whatIfDelta, whyFirst, type CompareRow, type PlanDay, type PlanKpis, type SetsPlanRow,
} from "@/lib/domain/plannerAdvice";
import type { JsonSchema, ObjectSchema } from "@/lib/domain/aiInput";
import type { ReadResult, ReadTool, ToolCtx } from "./types";

// The planner (the cutting-planning app beside this one) for the assistant:
// its plans, one day of a week plan, the backlog, a plan's capacity, nesting
// and actual cuts — and its RUNS: every plan method against every nesting
// method on the week's demand, and a what-if against the plan. A run writes
// only the planner's own work folders (97_App/data/sims, compares): nothing
// in the library, the plans folder or this app's data — so it needs no
// confirmation. Building, nesting or accepting a real plan is not here.
// Every tool is on the Planning screen: a person without it has none of them.

const TABS = ["planning"] as const;
const PLANS = "/planner?p=" + encodeURIComponent("/planning/plans/");
const planLink = (path: string) => "/planner?p=" + encodeURIComponent(`/planning/plans/view/?path=${encodeURIComponent(path)}`);
/** How often a waiting run is asked about, and the longest one question waits. */
const POLL_MS = 3_000;
const WAIT_MAX_MS = 8 * 60_000;
/** Kept before the question's deadline, for the model to write its answer. */
const ANSWER_ROOM_MS = 20_000;

const fail = (e: unknown): ReadResult => ({ ok: false, text: userMessage(e, "planner") });
const json = (o: unknown, links?: ReadResult["links"]): ReadResult => {
  const text = JSON.stringify(o);
  // too long even with its lists cut: the model is told so, never sent half a JSON
  if (text.length > TEXT_MAX) return { ok: false, text: `The planner's answer is too long to read whole (${text.length} characters). Ask for one day or one plan at a time.` };
  return { ok: true, text, ...(links ? { links } : {}) };
};

const DAY = { type: "string", maxLength: 20, description: "One day of the plan: its date YYYY-MM-DD (or the plan's day label, e.g. 06-Dec Sun). A day is a slice of the WEEK plan, never a plan built for that day alone." } as const;
const UNITS: Record<string, JsonSchema> = Object.fromEntries(PLAN_ASSY.map((a) => [a, { type: "integer", minimum: 0, maximum: 500 }]));
const RUN_PROPS = {
  start_date: { type: "string", format: "date", description: "The plan's first cutting day (not a Friday). Default: the next working day." },
  first: { type: "array", maxItems: 30, items: { type: "string", maxLength: 40 }, description: "Models (BOMs) to put first, in order. Default none." },
  lead_days: { type: "integer", minimum: 0, maximum: 10, description: "Cutting due = oven day minus these days. Default 4 (the plant's rule)." },
  per_day_units: { type: "object", additionalProperties: false, properties: { default: { type: "integer", minimum: 1, maximum: 200 }, ...UNITS }, description: "Complete units of each assembly per day. Default 30 each (the plant's only day capacity); change it only when asked." },
  day: DAY,
} as const;

interface RunInput { start_date?: string; first?: string[]; lead_days?: number; per_day_units?: Record<string, number>; day?: string }

/** The week's demand from Orders, as the planner's weekly-plan workbook (the same plan = the same file). */
async function weekDemand(signal?: AbortSignal): Promise<string> {
  const d = await plannerPost<{ id: string }>("/api/demand/main-app", {}, { timeoutMs: 60_000, signal });
  return d.id;
}

/** The planner runs one comparison or preview at a time: what runs now, in words, or null. */
async function runningNow(signal?: AbortSignal): Promise<string | null> {
  const b = await planner<{ sim?: boolean; compare?: boolean }>("/api/busy", { signal });
  if (b.compare) return "A comparison of the plan methods is running on the planner. Read it with get_compare_result, or try again in a minute.";
  if (b.sim) return "A plan preview is running on the planner. Read it with get_plan_preview_result, or try again in a minute.";
  return null;
}

/** Whether a running comparison was started with these inputs (its sched_params). */
export function sameRun(params: Record<string, unknown> | null | undefined, body: ReturnType<typeof runBody>): boolean {
  if (!params) return false;
  const units = (v: unknown) => JSON.stringify(v ?? null);
  return params.start_date === body.start_date
    && JSON.stringify(params.priority_first ?? []) === JSON.stringify(body.first)
    && Number(params.lead_days ?? 4) === body.lead_days
    && (body.per_day_units === null || units(params.per_day_units) === units(body.per_day_units));
}

function runBody(input: RunInput, ctx: ToolCtx, demandId: string) {
  return {
    demand_id: demandId,
    start_date: input.start_date ?? nextWorkDayISO(ctx.todayISO),
    first: input.first ?? [],
    lead_days: input.lead_days ?? 4,
    per_day_units: input.per_day_units ?? null,
  };
}

const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
});

/** Ask about a run until it finishes, the question's time is nearly spent, or the longest wait passes. */
async function waitFor<T extends { running?: boolean }>(read: () => Promise<T>, ctx: ToolCtx): Promise<T> {
  const until = Math.min(Date.now() + WAIT_MAX_MS, (ctx.deadline ?? Infinity) - ANSWER_ROOM_MS);
  let r = await read();
  while (r.running && Date.now() + POLL_MS < until && !ctx.signal?.aborted) {
    await sleep(POLL_MS, ctx.signal);
    r = await read();
  }
  return r;
}

// ---------------------------------------------------------------- comparison

interface CompareStatus { compare_id: string | null; running: boolean; rows: CompareRow[]; params?: { start_date?: string; per_day_units?: unknown; lead_days?: number; priority_first?: string[] } | null }

/** What the model gets of a comparison: the 16 combinations ranked, each plan method's week, and the day asked for. */
export function compareText(s: CompareStatus, day?: string): ReadResult {
  if (!s.compare_id) return { ok: false, text: "No comparison has been run yet." };
  if (s.running) {
    const done = s.rows.filter((r) => !r.running).map((r) => r.plan_method);
    return json({ compare_id: s.compare_id, running: true, finished_methods: done, note: "Still running on the planner. Read it again with get_compare_result in a minute; do not start another." });
  }
  const ranked = rankCombos(s.rows);
  const errors = s.rows.filter((r) => r.error).map((r) => ({ plan_method: r.plan_method, error: String(r.error).slice(-400) }));
  if (ranked.length === 0) return { ok: false, text: `The comparison ${s.compare_id} finished without a result: ${JSON.stringify(errors)}` };
  const methods = s.rows.filter((r) => r.kpis).map((r) => {
    const k = r.kpis as PlanKpis;
    const days = r.per_day ?? [];
    const one = day ? pickDay(days, engineDayLabel(day) ?? day) ?? pickDay(days, day) : null;
    return {
      plan_method: r.plan_method,
      label: PLAN_METHOD_LABEL[r.plan_method as keyof typeof PLAN_METHOD_LABEL] ?? r.plan_method,
      week_end: k.week_end ?? null, fits_in_week: k.fits_in_week ?? null,
      days: k.days, late_units: k.late_units ?? 0, max_late_days: k.max_late_days ?? 0,
      overflow_units: k.overflow_units ?? {}, scheduler_sheets_estimate: k.issued, waste_sheets: k.waste,
      per_day: weekDays(days, k.week_end).map((d) => ({ day: d.day, complete_sets: d.complete_sets, units: d.units, sheets: d.issued, late_units: d.late_units })),
      ...(day ? { day: one ? { day: one.day, date: one.date, complete_sets: one.complete_sets, units: one.units, sheets: one.issued, waste: one.waste, late_units: one.late_units, capacity: one.capacity } : `no cutting on ${day} in this plan` } : {}),
    };
  });
  return json({
    compare_id: s.compare_id,
    inputs: s.params ? { start_date: s.params.start_date, lead_days: s.params.lead_days, per_day_units: s.params.per_day_units ?? "30 of each assembly" } : null,
    best: { ...ranked[0], why: whyFirst(ranked[0], ranked[1]) },
    ranking_rule: "fewest late units, then most complete sets inside the week, then fewest units carried past the week, then fewest sheets, then fewest programs",
    combinations: ranked.map((c) => ({ ...c, nest_label: c.nest_method ? NEST_METHOD_LABEL[c.nest_method] : "nesting preview did not run" })),
    methods,
    ...(errors.length ? { failed: errors } : {}),
    note: "Sheets, scrap and programs are the planner's FAST nesting preview (rectangles), good for ranking; the exact nesting is made by Generate nesting on the built plan and may differ by a few sheets.",
  }, [{ label: "Plans", href: PLANS }]);
}

interface CompareInput extends RunInput { wait?: boolean }

export const comparePlanMethods: ReadTool<CompareInput> = {
  kind: "read", serial: true, name: "compare_plan_methods", title: "Comparing every plan and nesting method",
  status: () => "Running all plan methods × nesting methods on the planner",
  tabs: TABS,
  description: "RUNS the planner on this week's demand (from Orders) once per plan method — as_file, by_model, complete_sets, least_scrap — each with the fast nesting preview of the four nesting methods (operator, repeat_fill, hybrid, auto): 16 combinations, ranked by the plant's rules (no late, most complete sets in the week, least carried over, fewest sheets, fewest programs). Use it for 'which plan / method is best, cheapest, fewest sheets, fewest late this week'. Optional day = that day's slice of each method's week plan. Writes nothing to the plans or the library (the planner's comparison folder only). Takes about one to a few minutes; when it is still running at the end it returns its id: read it with get_compare_result.",
  schema: { type: "object", additionalProperties: false, properties: { ...RUN_PROPS, wait: { type: "boolean", description: "false = start it and return at once. Default true (wait for the result)." } } } as ObjectSchema,
  async run(input, ctx) {
    try {
      const signal = ctx.signal;
      const now = await planner<CompareStatus>("/api/compare/status", { signal });
      const body = runBody(input, ctx, "");
      let id: string | null = null;
      // a comparison already running on the same inputs is this one; another one waits
      if (now.running && now.compare_id && sameRun(now.params, body)) id = now.compare_id;
      else {
        const busy = await runningNow(signal);
        if (busy) return { ok: false, text: busy };
        id = (await plannerPost<{ compare_id: string }>("/api/compare/start", { ...body, demand_id: await weekDemand(signal) }, { timeoutMs: 120_000, signal })).compare_id;
      }
      const read = () => planner<CompareStatus>(`/api/compare/status?id=${encodeURIComponent(id!)}`, { signal });
      const s = input.wait === false ? await read() : await waitFor(read, ctx);
      return compareText(s, input.day);
    } catch (e) {
      return fail(e);
    }
  },
};

export const getCompareResult: ReadTool<{ compare_id?: string; day?: string }> = {
  kind: "read", name: "get_compare_result", title: "Reading the plan methods' comparison",
  tabs: TABS,
  description: "The result of a plan × nesting methods comparison (compare_plan_methods): ranked combinations, each method's week and the day asked for. Without compare_id, the latest. Waits no longer than a few seconds: a run still going says so.",
  schema: { type: "object", additionalProperties: false, properties: { compare_id: { type: "string", pattern: "^C[0-9-]{8,20}$" }, day: DAY } },
  async run(input) {
    try {
      const s = await planner<CompareStatus>(`/api/compare/status${input.compare_id ? `?id=${encodeURIComponent(input.compare_id)}` : ""}`);
      return compareText(s, input.day);
    } catch (e) {
      return fail(e);
    }
  },
};

// ---------------------------------------------------------------- one method, what-if

interface SimReport { kpis?: PlanKpis; per_day?: PlanDay[]; sets_plan?: SetsPlanRow[]; late?: unknown[]; overflow?: unknown[] }
interface SimStatus {
  sim_id: string | null; running: boolean; error?: string;
  result?: { base?: SimReport; scenario?: SimReport | null; moved?: unknown[]; nest_preview?: { totals?: unknown; method?: string }; seconds?: number };
  params?: { start_date?: string; plan_method?: string; nest_method?: string; scenario?: unknown };
}

const LIST_MAX = 40;
const cut = <T,>(rows: readonly T[] | undefined) => ({ rows: (rows ?? []).slice(0, LIST_MAX), total: rows?.length ?? 0 });

/** One plan's week, or one day of it: the days, each day's models (sets), what is late and what spills past the week. */
function weekOf(r: SimReport, day?: string) {
  const k = r.kpis ?? {};
  const days = r.per_day ?? [];
  if (day) {
    const one = pickDay(days, engineDayLabel(day) ?? day) ?? pickDay(days, day);
    if (!one) return { day, note: `No cutting on ${day} in this week plan.`, plan_days: days.map((d) => d.day) };
    return {
      day: one.day, date: one.date, complete_sets: one.complete_sets, units: one.units, sheets: one.issued, waste: one.waste, late_units: one.late_units, capacity: one.capacity,
      models: (r.sets_plan ?? []).filter((x) => x.day === one.day).sort((a, b) => b.sets - a.sets || a.model.localeCompare(b.model)),
      late: (r.late as { day?: string }[] | undefined)?.filter((x) => x.day === one.day).slice(0, LIST_MAX) ?? [],
    };
  }
  return {
    kpis: { days: k.days, late_units: k.late_units, max_late_days: k.max_late_days, sheets_estimate: k.issued, waste: k.waste, week_end: k.week_end, fits_in_week: k.fits_in_week, overflow_units: k.overflow_units },
    per_day: weekDays(days, k.week_end).map((d) => ({ day: d.day, date: d.date, complete_sets: d.complete_sets, units: d.units, sheets: d.issued, late_units: d.late_units })),
    late: cut(r.late), overflow: cut(r.overflow),
  };
}

export function simText(s: SimStatus, day?: string): ReadResult {
  if (!s.sim_id) return { ok: false, text: "No plan preview has been run yet." };
  if (s.running) return json({ sim_id: s.sim_id, running: true, note: "Still running on the planner. Read it again with get_plan_preview_result in a minute; do not start another." });
  if (!s.result?.base) return { ok: false, text: `The preview ${s.sim_id} failed: ${String(s.error ?? "no result").slice(-600)}` };
  const r = s.result;
  const out: Record<string, unknown> = {
    sim_id: s.sim_id,
    inputs: s.params ? { start_date: s.params.start_date, plan_method: s.params.plan_method, nest_method: s.params.nest_method, scenario: s.params.scenario ?? null } : null,
    base: weekOf(r.base!, day),
    nesting_preview: r.nest_preview?.totals ?? null,
  };
  if (r.scenario) {
    out.what_if = weekOf(r.scenario, day);
    out.changes = whatIfDelta(r.base!.kpis ?? {}, r.scenario.kpis ?? {});
    out.moved = cut(r.moved);
  }
  out.note = "A preview: nothing is built or saved. Sheets are the scheduler's estimate and the fast nesting preview; the exact nesting comes with Generate nesting on a built plan.";
  return json(out, [{ label: "Plans", href: PLANS }]);
}

interface PreviewInput extends RunInput {
  plan_method?: string;
  nest_method?: string;
  scenario?: { urgent?: Record<string, unknown>[]; capacity?: { date: string; units: Record<string, number> }[]; shortage?: { material: string; thk: number; size: string; until: string }[] };
  wait?: boolean;
}

export const previewPlan: ReadTool<PreviewInput> = {
  kind: "read", serial: true, name: "preview_plan", title: "Previewing a week plan",
  status: (i) => (i.scenario ? "Running the what-if on the planner" : "Previewing the week plan on the planner"),
  tabs: TABS,
  description: "RUNS the planner's preview of this week's plan (demand from Orders) with ONE plan method and nesting method, optionally against a WHAT-IF: urgent orders (model, so, due, units per assembly), a day's capacity (date + units per assembly; 0 = no cutting, e.g. a machine down or a holiday) or a material shortage (material, thickness, sheet size, available from). Returns the week (or one day of it: its models and sets), late units, what spills past the week, the nesting preview, and with a what-if the changes and what moved. Use it for 'what would day X hold', 'what if order Y comes urgent', 'what if Bodor is down Tuesday', 'what if 2 mm runs out'. Writes nothing to the plans or the library. About a minute.",
  schema: {
    type: "object", additionalProperties: false,
    properties: {
      ...RUN_PROPS,
      plan_method: { type: "string", enum: [...PLAN_METHODS], description: "Default by_model (the planner's default)." },
      nest_method: { type: "string", enum: [...NEST_METHODS], description: "Default repeat_fill (the planner's default)." },
      scenario: {
        type: "object", additionalProperties: false,
        properties: {
          urgent: { type: "array", maxItems: 20, items: { type: "object", additionalProperties: false, required: ["model"], properties: { model: { type: "string", maxLength: 40 }, so: { type: "string", maxLength: 40 }, due: { type: "string", format: "date" }, ...UNITS } } },
          capacity: { type: "array", maxItems: 31, items: { type: "object", additionalProperties: false, required: ["date", "units"], properties: { date: { type: "string", format: "date" }, units: { type: "object", additionalProperties: false, properties: UNITS } } } },
          shortage: { type: "array", maxItems: 20, items: { type: "object", additionalProperties: false, required: ["material", "thk", "size", "until"], properties: { material: { type: "string", enum: ["MS HR", "GI", "SS", "Aluzinc"] }, thk: { type: "number", minimum: 0.5, maximum: 50 }, size: { type: "string", enum: ["1500x3000", "1220x2440"] }, until: { type: "string", format: "date" } } } },
        },
      },
      wait: { type: "boolean", description: "false = start it and return at once. Default true." },
    },
  } as ObjectSchema,
  async run(input, ctx) {
    try {
      const signal = ctx.signal;
      const busy = await runningNow(signal);
      if (busy) return { ok: false, text: busy };
      const urgent = input.scenario?.urgent?.map((u) => ({ ...u, so: (u.so as string | undefined) || "URGENT" }));
      const scenario = input.scenario ? { urgent: urgent ?? [], capacity: input.scenario.capacity ?? [], shortage: input.scenario.shortage ?? [] } : null;
      const body = { ...runBody(input, ctx, await weekDemand(signal)), plan_method: input.plan_method ?? null, nest_method: input.nest_method ?? null, scenario };
      const { sim_id } = await plannerPost<{ sim_id: string }>("/api/sim/start", body, { timeoutMs: 120_000, signal });
      const read = () => planner<SimStatus>(`/api/sim/status?id=${encodeURIComponent(sim_id)}`, { signal });
      const s = input.wait === false ? await read() : await waitFor(read, ctx);
      return simText(s, input.day);
    } catch (e) {
      return fail(e);
    }
  },
};

export const getPlanPreviewResult: ReadTool<{ sim_id?: string; day?: string }> = {
  kind: "read", name: "get_plan_preview_result", title: "Reading the plan preview",
  tabs: TABS,
  description: "The result of a week-plan preview or what-if (preview_plan): the week or one day of it, late, overflow, nesting preview, and the what-if's changes. Without sim_id, the latest.",
  schema: { type: "object", additionalProperties: false, properties: { sim_id: { type: "string", pattern: "^S[0-9-]{8,20}$" }, day: DAY } },
  async run(input) {
    try {
      return simText(await planner<SimStatus>(`/api/sim/status${input.sim_id ? `?id=${encodeURIComponent(input.sim_id)}` : ""}`), input.day);
    } catch (e) {
      return fail(e);
    }
  },
};

// ---------------------------------------------------------------- built plans

interface PlanListRow { name: string; path: string; mtime: number; app_run?: boolean; check?: { passed?: number; total?: number; verdict?: string | null } }

export const getPlannerPlans: ReadTool<{ limit?: number }> = {
  kind: "read", cacheable: true, name: "get_planner_plans", title: "Listing the built plans",
  tabs: TABS,
  description: "The cutting plans built in the planner, newest first: name, path (what the other plan tools take), when built, release check (passed/total, verdict), whether accepted (its units are the open demand being cut; null = the planner did not say), and what the planner is running now. Use before reading a plan, or for 'which plans do we have / which is accepted'.",
  schema: { type: "object", additionalProperties: false, properties: { limit: { type: "integer", minimum: 1, maximum: 30 } } },
  async run(input) {
    try {
      const [list, busy] = await Promise.all([planner<PlanListRow[]>("/api/plans"), planner<Record<string, boolean>>("/api/busy").catch(() => null)]);
      const rows = list.slice(0, input.limit ?? 12);
      // every listed plan asked (null: the planner did not say)
      const accepted = await Promise.all(rows.map((p) => planner<{ accepted?: boolean }>(`/api/plan/actuals?path=${encodeURIComponent(p.path)}`, { timeoutMs: 15_000 }).then((a) => !!a?.accepted, () => null)));
      return json({
        running_now: busy,
        plans: rows.map((p, i) => ({ name: p.name, path: p.path, built: Number.isFinite(p.mtime) ? new Date(p.mtime * 1000).toISOString() : null, app_built: !!p.app_run, release_check: p.check ? `${p.check.passed ?? 0}/${p.check.total ?? 0}` : null, verdict: p.check?.verdict ?? null, accepted: accepted[i] })),
        total: list.length,
      }, [{ label: "Plans", href: PLANS }, ...rows.slice(0, 5).map((p) => ({ label: p.name, href: planLink(p.path) }))]);
    } catch (e) {
      return fail(e);
    }
  },
};

interface PlanData {
  path: string; name: string; title?: string; days: string[]; models: string[];
  finished: ({ day: string; model: string; sets: number } & Partial<Record<string, number>>)[];
  issue: Record<string, { machine: string; material?: string; thk?: number; size?: string; issue: number | null; net: number | null }[]>;
  check?: { items?: { n: number; status: string; text: string }[]; verdict?: string | null; passed?: number; total?: number };
}

const PATH = { type: "string", minLength: 5, maxLength: 400, description: "The plan's path, as get_planner_plans lists it." } as const;

export const getPlannerPlan: ReadTool<{ path: string; day?: string }> = {
  kind: "read", cacheable: true, name: "get_planner_plan", title: "Reading a built plan",
  tabs: TABS,
  description: "One built cutting plan: its days with complete sets and sheets issued per day, the release check (failed items named), and with day = that day of the plan: the models with their sets and units per assembly, and the sheets per machine, material, thickness and size. Use for 'what does plan X cut on Sunday', 'what did yesterday's plan hold'.",
  schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH, day: DAY } },
  async run(input) {
    try {
      const p = await planner<PlanData>(`/api/plan?path=${encodeURIComponent(input.path)}`, { timeoutMs: 120_000 });
      const total = (d: string) => p.issue[d]?.find((r) => r.machine === "Total");
      const check = { verdict: p.check?.verdict ?? null, passed: p.check?.passed, total: p.check?.total, failed: (p.check?.items ?? []).filter((i) => i.status !== "PASS").map((i) => `${i.n}. ${i.status}: ${i.text}`).slice(0, 15) };
      if (input.day) {
        const label = engineDayLabel(input.day) ?? input.day;
        const d = p.days.find((x) => x.toLowerCase() === label.toLowerCase() || x.toLowerCase() === input.day!.toLowerCase());
        if (!d) return { ok: false, text: `The plan has no day ${input.day}. Its days: ${p.days.join(", ")}` };
        const models = p.finished.filter((f) => f.day === d).map((f) => ({ model: f.model, sets: f.sets, ...Object.fromEntries(PLAN_ASSY.map((a) => [a, f[a] ?? 0])) }));
        return json({ plan: p.name, day: d, complete_sets: models.reduce((s, m) => s + m.sets, 0), models, sheets: (p.issue[d] ?? []).filter((r) => r.machine !== "Total"), sheets_total: total(d) ?? null, release_check: check }, [{ label: p.name, href: planLink(p.path) }]);
      }
      const days = p.days.map((d) => ({ day: d, complete_sets: p.finished.filter((f) => f.day === d).reduce((s, f) => s + f.sets, 0), sheets_issued: total(d)?.issue ?? null, sheets_net: total(d)?.net ?? null }));
      return json({ plan: p.name, title: p.title, models: p.models.length, days, release_check: check }, [{ label: p.name, href: planLink(p.path) }]);
    } catch (e) {
      return fail(e);
    }
  },
};

/** A planner answer with its long lists cut to their first rows (and how many there were), at any depth. */
export function trimmed(o: unknown): unknown {
  if (Array.isArray(o)) return o.length > LIST_MAX ? { first: o.slice(0, LIST_MAX).map(trimmed), of: o.length } : o.map(trimmed);
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, trimmed(v)]));
  return o;
}

/** The most text one planner read sends the model. */
const TEXT_MAX = 60_000;

function passThrough(name: string, title: string, description: string, url: (path: string) => string, pick?: (o: Record<string, unknown>) => unknown): ReadTool<{ path: string }> {
  return {
    kind: "read", cacheable: true, name, title, tabs: TABS, description,
    schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH } },
    async run(input) {
      try {
        const o = await planner<Record<string, unknown>>(url(input.path), { timeoutMs: 120_000 });
        return json(trimmed(pick ? pick(o) : o), [{ label: "Plan", href: planLink(input.path) }]);
      } catch (e) {
        return fail(e);
      }
    },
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

export const getPlanActuals = passThrough(
  "get_plan_actuals", "Reading a plan's actual cuts",
  "An ACCEPTED plan's rows (model, SO, MO, assembly): units planned, units in the workshop file, units actually cut (from the Machine plan), and the totals per assembly — what is still open (the backlog it leaves). Use for 'plan against actual', 'what did we not cut of plan X'.",
  (p) => `/api/plan/actuals?path=${encodeURIComponent(p)}`,
);

export const getPlannerBacklog: ReadTool<Record<string, never>> = {
  kind: "read", cacheable: true, name: "get_planner_backlog", title: "Reading the planning backlog",
  tabs: TABS,
  description: "The planning backlog: open units of accepted plans that were not cut (per plan and assembly, oldest due), each row, and accepted plans still waiting for their actual cuts (no new plan can be built until those are in). The backlog is cut first in the next plan.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  async run() {
    try {
      return json(trimmed(await planner<Record<string, unknown>>("/api/backlog")), [{ label: "Plans", href: PLANS }]);
    } catch (e) {
      return fail(e);
    }
  },
};

export const PLANNER_TOOLS = [
  comparePlanMethods, getCompareResult, previewPlan, getPlanPreviewResult,
  getPlannerPlans, getPlannerPlan, getPlanCapacity, getPlanNesting, getPlanActuals, getPlannerBacklog,
] as const;
