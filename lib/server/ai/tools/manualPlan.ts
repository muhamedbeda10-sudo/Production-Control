import "server-only";
import { planner, plannerPost } from "@/lib/server/plannerApi";
import { plannerHref } from "@/lib/domain/planning";
import { PLAN_ASSY, PLAN_METHODS } from "@/lib/domain/plannerAdvice";
import { applyLayoutEdits, LAYOUT_EDIT_OPS, layoutDay, layoutDays, type Assy, type LayoutEdit, type OrderLine, type Layout } from "@/lib/domain/dayLayout";
import type { JsonSchema, ObjectSchema } from "@/lib/domain/aiInput";
import type { ReadResult, ReadTool, ToolCtx } from "./types";
import { json } from "./result";
import { guardedPlanner, PATH, planLink, RUN_PROPS, runBody, waitWhile, weekDemand, type RunInput } from "./planner";

// Planning the week WITH the person (#504, ADR 0058): the assistant works on the
// planner's Manual plan session (D190), the same Day layout the Manual editor of New
// plan shows. It opens the Day layout for the week's inputs, turns what the person
// asks into edits of the Day layout (lib/domain/dayLayout.ts), and the engine's
// check of the session judges every layout: its issues, its numbers and the
// comparison with the automatic methods. The Day layout is saved after each edit, so
// the person can go on in the editor. Like the other runs it writes only the
// planner's own work folder (97_App/data/manual): no card. Building the plan
// from the Day layout, a batch size and nesting are cards (./plannerActions.ts).

const NEW_PLAN = plannerHref("/planning/new/");
export const SESSION_ID = { type: "string", pattern: "^M[0-9]{8}-[0-9]{6}$", description: "The Day layout's id, as open_manual_plan gives it." } as const;
/** Issues shown to the model: the errors first, then the warnings, at most this many. */
const ISSUES_MAX = 30;

export interface ManualSummary { complete_sets_week: number; complete_sets_total: number; late_units: number; late_unit_days: number; issued: number; waste: number; overflow_units: number; days: number }
interface ManualIssue { level: "error" | "warning"; rule: string; text: string }
export interface ManualCheck {
  ok: boolean; errors: number; warnings: number; issues: ManualIssue[]; summary: ManualSummary;
  per_day: { day: string; date: string; complete_sets?: number; units?: Record<string, number>; issued?: number; late_units?: number }[];
  compare: { best: string; rows: { measure: string; manual: number; best: number; delta: number; better: string }[] };
}
export interface ManualSession {
  session_id: string; best: string;
  days: { date: string; label: string; limit: Record<string, number>; in_week: boolean }[];
  lines: OrderLine[];
  methods: Record<string, { layout: Layout; summary: ManualSummary }>;
  draft: { layout: Layout; saved: string; note: string } | null;
  params: { start_date: string; week_end: string | null; lead_days?: number; per_day_units?: Record<string, number> };
  inputs: { demand_id: string; start_date: string; priority_first?: string[]; lead_days?: number; per_day_units?: Record<string, number> | null; tracker_id?: string | null; weekly_sheet?: string | null; scenario?: unknown };
  weekly_plan?: { blocked?: unknown[]; warnings?: string[] };
}
interface ManualStatus { session_id: string; running: boolean; ready: boolean; error?: string }

export const readSession = (id: string, signal?: AbortSignal) => planner<ManualSession>(`/api/manual/session?id=${encodeURIComponent(id)}`, { timeoutMs: 60_000, signal });
export const checkLayout = (id: string, layout: Layout, signal?: AbortSignal) => plannerPost<ManualCheck>("/api/manual/check", { session_id: id, layout }, { timeoutMs: 150_000, signal });

/** The layout an edit starts from: the saved Day layout (else the best automatic method), a named method, or nothing;
 *  a method the session did not plan is said in words. */
export function baseLayout(s: ManualSession, base: string | undefined): { layout: Layout; from: string } | string {
  if (base === "empty") return { layout: {}, from: "empty" };
  if (base && base !== "saved") return s.methods[base] ? { layout: s.methods[base].layout, from: base } : `This Manual plan has no ${base} plan to start from (it has ${Object.keys(s.methods).join(", ")}).`;
  return s.draft ? { layout: s.draft.layout, from: "the saved Day layout" } : { layout: s.methods[s.best]?.layout ?? {}, from: `${s.best} (no Day layout saved yet)` };
}

/** A check in short for the model: the numbers, the comparison with the best method and the issues, errors first. */
export function checkView(c: ManualCheck) {
  const issues = [...c.issues].sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1));
  return {
    ok: c.ok, errors: c.errors, warnings: c.warnings,
    issues: issues.slice(0, ISSUES_MAX).map((i) => `${i.level}: ${i.text}`), ...(issues.length > ISSUES_MAX ? { more_issues: issues.length - ISSUES_MAX } : {}),
    numbers: c.summary,
    against_best_method: { best: c.compare.best, rows: c.compare.rows.map((r) => ({ measure: r.measure, draft: r.manual, best: r.best, delta: r.delta, better: r.better })) },
    per_day: c.per_day.map((d) => ({ date: d.date, complete_sets: d.complete_sets, units: d.units, sheets_estimate: d.issued, late_units: d.late_units })),
  };
}

// ---------------------------------------------------------------- open

interface OpenInput extends Omit<RunInput, "day"> { day?: string }

/** The session's inputs as the planner keys them, with the editor's defaults (its models first come from the demand's
 *  preview): the same inputs find the same session in the editor. */
async function sessionBody(input: OpenInput, ctx: ToolCtx, demand_id: string) {
  const b = runBody(input, ctx);
  const first = input.first ?? (await planner<{ default_first?: string[] }>(`/api/demand/preview?id=${encodeURIComponent(demand_id)}`, { timeoutMs: 60_000, signal: ctx.signal })).default_first ?? [];
  return { demand_id, start_date: b.start_date, first, tracker_id: null, lead_days: b.lead_days, sheet: null, per_day_units: b.per_day_units, scenario: null };
}

function openView(s: ManualSession, day?: string): ReadResult {
  const { layout, from } = baseLayout(s, "saved") as { layout: Layout; from: string };
  return json({
    session_id: s.session_id,
    inputs: { start_date: s.params.start_date, week_end: s.params.week_end, lead_days: s.inputs.lead_days, per_day_units: s.inputs.per_day_units ?? "30 of each assembly", models_first: s.inputs.priority_first ?? [] },
    days: s.days.map((d) => ({ date: d.date, label: d.label, limit: d.limit, in_week: d.in_week })),
    order_lines: s.lines.map((l) => ({ model: l.model, so: l.so, mo: l.mo, backlog: !!l.backlog, units: l.units, due_first: l.due_first, due_last: l.due_last })),
    methods: Object.fromEntries(Object.entries(s.methods).map(([m, v]) => [m, v.summary])),
    best_method: s.best,
    draft: s.draft ? { saved: s.draft.saved, note: s.draft.note || null, days: layoutDays(s.draft.layout) } : null,
    ...(s.weekly_plan?.blocked?.length || s.weekly_plan?.warnings?.length ? { weekly_plan: s.weekly_plan } : {}),
    ...(day ? { day: { from, ...layoutDay(layout, day) } } : {}),
    note: "Edit it with edit_day_layout (the engine checks every edit; the Day layout is saved). Nothing is built until the person approves propose_build_manual_plan.",
  }, [{ label: "New plan (Manual)", href: NEW_PLAN }]);
}

export const openManualPlan: ReadTool<OpenInput> = {
  kind: "read", serial: true, name: "open_manual_plan", title: "Opening the week's Manual plan",
  status: () => "Preparing the week's Manual plan on the planner",
  access: "planning.plan",
  description: "OPENS the person's Manual plan for this week's demand (from Orders): the planner's Manual plan session for these inputs, the same Day layout the Manual editor of New plan shows (made the first time, about a minute; found again after). Returns the session_id, the plan's days with each day's limit, the open order lines (backlog first, with their units per assembly and cut due days), the four automatic methods' numbers and the best one, the saved Day layout per day (null = none yet: an edit starts from the best method), and with day = that day's rows of the Day layout. Use it to start planning WITH the person ('let's plan the week', 'what should go first', 'put order X first'), then change it with edit_day_layout. Writes only the planner's work folder.",
  schema: { type: "object", additionalProperties: false, properties: { ...Object.fromEntries(Object.entries(RUN_PROPS).filter(([k]) => k !== "day")), day: { type: "string", format: "date", description: "Show this day's rows of the Day layout." } } } as ObjectSchema,
  run: guardedPlanner(async (input, ctx) => {
    const signal = ctx.signal;
    const body = await sessionBody(input, ctx, await weekDemand(signal));
    const found = await plannerPost<{ session_id: string | null }>("/api/manual/find", body, { signal });
    const id = found.session_id ?? (await plannerPost<{ session_id: string }>("/api/manual/start", body, { timeoutMs: 120_000, signal })).session_id;
    const status = () => planner<ManualStatus>(`/api/manual/status?id=${encodeURIComponent(id)}`, { signal });
    let st = await status();
    if (st.running) {
      await waitWhile(async () => (await status()).running, ctx);
      st = await status();
    }
    if (st.error) return { ok: false, text: `The Manual plan could not be prepared: ${st.error.slice(-500)}` };
    if (!st.ready) return json({ session_id: id, preparing: true, note: "Still being prepared on the planner. Open it again with open_manual_plan in a minute; do not start another." });
    return openView(await readSession(id, signal), input.day);
  }),
};

// ---------------------------------------------------------------- edit

const LINE_PROPS = {
  model: { type: "string", maxLength: 40, description: "The order line's model (BOM)." },
  so: { type: "string", maxLength: 40, description: "Its SO, when the model has more than one line." },
  mo: { type: "string", maxLength: 40, description: "Its MO, when the model has more than one line." },
} as const;
const DATE = (what: string) => ({ type: "string", format: "date", description: what }) as const;
const UNIT_PROPS: Record<string, JsonSchema> = Object.fromEntries(PLAN_ASSY.map((a) => [a, { type: "integer", minimum: 0, maximum: 2000, description: `set: the line's ${a} units on the day.` }]));

const EDIT_ITEM = {
  type: "object", additionalProperties: false, required: ["op"],
  properties: {
    op: { type: "string", enum: [...LAYOUT_EDIT_OPS], description: "move = units of a line from one day to another (from, to; units of each assembly it has that day, all when not given; assy = one assembly only). set = the line's exact units on a day (day + CF/TC/TN/CB; 0 takes it off). move_day = every row of a day onto another (from, to). first = the line to the top of its day (day)." },
    ...LINE_PROPS,
    from: DATE("move / move_day: the day it leaves."), to: DATE("move / move_day: the day it goes to."), day: DATE("set / first: the day."),
    units: { type: "integer", minimum: 1, maximum: 2000, description: "move: how many units of each assembly." },
    assy: { type: "string", enum: [...PLAN_ASSY], description: "move: one assembly only." },
    ...UNIT_PROPS,
  },
} as const;

/** The fields each edit takes: any other is refused, never dropped without a word. */
const LINE = ["model", "so", "mo"];
const EDIT_FIELDS: Record<LayoutEdit["op"], string[]> = {
  move: [...LINE, "from", "to", "units", "assy"], set: [...LINE, "day", ...PLAN_ASSY], move_day: ["from", "to"], first: [...LINE, "day"],
};

interface EditInput { session_id: string; base?: string; edits: LayoutEdit[]; note?: string; day?: string }

/** The raw edits as typed edits, or what is missing in words. */
function parseEdits(raw: Record<string, unknown>[]): LayoutEdit[] | string {
  const out: LayoutEdit[] = [];
  for (const [i, e] of raw.entries()) {
    const at = `Edit ${i + 1} (${String(e.op)})`;
    const need = (...k: string[]) => k.filter((x) => e[x] === undefined);
    const line = { model: e.model as string, so: e.so as string | undefined, mo: e.mo as string | undefined };
    const missing = e.op === "move_day" ? need("from", "to") : e.op === "move" ? need("model", "from", "to") : need("model", "day");
    if (missing.length) return `${at} needs ${missing.join(", ")}.`;
    const extra = Object.keys(e).filter((k) => k !== "op" && !EDIT_FIELDS[e.op as LayoutEdit["op"]].includes(k));
    if (extra.length) return `${at} does not take ${extra.join(", ")} (it takes ${EDIT_FIELDS[e.op as LayoutEdit["op"]].join(", ")}).`;
    if (e.op === "move_day") out.push({ op: "move_day", from: e.from as string, to: e.to as string });
    else if (e.op === "move") out.push({ op: "move", line, from: e.from as string, to: e.to as string, ...(e.units !== undefined ? { units: e.units as number } : {}), ...(e.assy ? { assy: e.assy as Assy } : {}) });
    else if (e.op === "first") out.push({ op: "first", line, day: e.day as string });
    else {
      const units = Object.fromEntries(PLAN_ASSY.filter((a) => e[a] !== undefined).map((a) => [a, e[a] as number]));
      if (!Object.keys(units).length) return `${at} needs the units of at least one of ${PLAN_ASSY.join(", ")}.`;
      out.push({ op: "set", line, day: e.day as string, units });
    }
  }
  return out;
}

export const editDayLayout: ReadTool<EditInput> = {
  kind: "read", serial: true, name: "edit_day_layout", title: "Changing the Day layout",
  status: () => "Checking the Day layout on the planner",
  access: "planning.plan",
  description: "CHANGES the person's Manual plan (open_manual_plan) with edits applied in order — move units of an order line between days, set a line's units on a day, move a whole day, put a line first in its day — starting from the saved Day layout (base saved, the default; with no Day layout saved yet the best automatic method), from a method's plan (base = its name: start from it), or from nothing (base empty). The engine then CHECKS the whole layout (every unit placed, day limits, TN + TC same day, material shortage = errors; late units and backlog not first = warnings) and the Day layout is SAVED (the Manual editor shows it). Returns the check: its errors and warnings in words, the numbers (complete units in the week, late units, sheets estimate, carried past the week) against the best automatic method, and each day. No edits = check the Day layout as it is. An edit that cannot apply (no such line, too few units that day) changes nothing and says why. Nothing is built: propose_build_manual_plan does that, once the person approves.",
  schema: {
    type: "object", additionalProperties: false, required: ["session_id"],
    properties: {
      session_id: SESSION_ID,
      base: { type: "string", enum: ["saved", "empty", ...PLAN_METHODS], description: "What the edits start from. Default saved." },
      edits: { type: "array", maxItems: 40, items: EDIT_ITEM, description: "In order. Leave out to check the Day layout as it is." },
      note: { type: "string", maxLength: 300, description: "A short note kept with the Day layout (what the person asked)." },
      day: { type: "string", format: "date", description: "Show this day's rows of the new Day layout." },
    },
  } as ObjectSchema,
  parse(raw) {
    const edits = parseEdits((raw.edits as Record<string, unknown>[] | undefined) ?? []);
    return typeof edits === "string" ? edits : { ...(raw as Omit<EditInput, "edits">), edits };
  },
  run: guardedPlanner(async (input, ctx) => {
    const s = await readSession(input.session_id, ctx.signal);
    const base = baseLayout(s, input.base);
    if (typeof base === "string") return { ok: false, text: `Nothing changed: ${base}` };
    const r = applyLayoutEdits(base.layout, input.edits, s.lines, s.days.map((d) => d.date));
    if ("error" in r) return { ok: false, text: `Nothing changed: ${r.error}` };
    const from = base.from;
    const check = await checkLayout(s.session_id, r.layout, ctx.signal);
    // a layout saved in the editor while the check ran is the person's: it is never written over
    if ((await readSession(s.session_id, ctx.signal)).draft?.saved !== s.draft?.saved) {
      return { ok: false, text: "Nothing saved: the Day layout was saved in the Manual editor while this edit was checked. Open it again (open_manual_plan) and redo the edit on it." };
    }
    await plannerPost("/api/manual/save", { session_id: s.session_id, layout: r.layout, note: input.note ?? s.draft?.note ?? "" }, { signal: ctx.signal });
    return json({
      session_id: s.session_id, started_from: from, edits_applied: input.edits.length, saved: true,
      check: checkView(check), days: layoutDays(r.layout),
      ...(input.day ? { day: layoutDay(r.layout, input.day) } : {}),
      note: check.ok ? "The Day layout keeps every hard rule: it can be built (propose_build_manual_plan) once the person wants it." : "The Day layout breaks hard rules (errors): it cannot be built until they are fixed — propose edits that fix them.",
    }, [{ label: "New plan (Manual)", href: NEW_PLAN }]);
  }),
};

// ---------------------------------------------------------------- batch sizes of a built plan

interface BatchModel { model: string; units: number; best_k: number; picked?: number | null; used_k?: number | null; options: Record<string, unknown>[]; today?: Record<string, unknown> }
export interface BatchStudy { available: boolean; models?: BatchModel[]; split?: unknown[]; nested?: boolean }

export const getPlanBatchOptions: ReadTool<{ path: string; model?: string }> = {
  kind: "read", cacheable: true, name: "get_plan_batch_options", title: "Reading a plan's batch sizes",
  access: "planning.plan",
  description: "A built plan's batch study (D211): per model the batch sizes (units cut as one kit) it could take, each with its sheets, utilisation, scrap and programs, the best one, the one the plan was built with and the person's pick; and what could not go on one day. Use for 'which kit size for model X', 'why is this model cut in batches of N'. To change them, propose_batch_sizes.",
  schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH, model: { type: "string", maxLength: 40, description: "Only this model." } } },
  run: guardedPlanner(async (input, ctx) => {
    const b = await planner<BatchStudy>(`/api/plan/batch?path=${encodeURIComponent(input.path)}`, { timeoutMs: 60_000, signal: ctx.signal });
    if (!b.available) return { ok: false, text: "This plan has no batch study (it was built before D211 or by another flow): build it again to get one." };
    const models = (b.models ?? []).filter((m) => !input.model || m.model.toLowerCase() === input.model.toLowerCase());
    if (!models.length) return { ok: false, text: `${input.model} is not a model of this plan.` };
    return json({ models, split: b.split ?? [], nested: !!b.nested }, [{ label: "Plan", href: planLink(input.path) }]);
  }),
};

export const MANUAL_PLAN_TOOLS = [openManualPlan, editDayLayout, getPlanBatchOptions] as const;
