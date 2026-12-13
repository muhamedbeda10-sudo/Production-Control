import "server-only";
import { UserError } from "@/lib/server/errors";
import { planner, plannerPost } from "@/lib/server/plannerApi";
import { plannerHref } from "@/lib/domain/planning";
import { MANUAL_BASE_METHODS, PLAN_ASSY } from "@/lib/domain/plannerAdvice";
import { applyLayoutEdits, editFieldsProblem, LAYOUT_EDIT_OPS, layoutDay, layoutDays, type LayoutEdit, type OrderLine, type Layout } from "@/lib/domain/dayLayout";
import type { JsonSchema, ObjectSchema } from "@/lib/domain/aiInput";
import type { ReadResult, ReadTool, ToolCtx } from "./types";
import { json } from "./result";
import { guardedPlanner, RUN_PROPS, runBody, waitWhile, weekDemand, type RunInput } from "./planner";

// Planning the week WITH the person (#504, ADR 0058): the assistant works on the
// planner's Manual plan session (D190), the same Day layout the Manual editor of New
// plan shows. It opens the Day layout for the week's inputs, turns what the person
// asks into edits of the Day layout (lib/domain/dayLayout.ts), and the engine's
// check of the session judges every layout: its issues, its numbers and the
// comparison with the automatic plan. The Day layout is saved after each edit, so
// the person can go on in the editor. Like the other runs it writes only the
// planner's own work folder (97_App/data/manual): no card. Building the plan
// from the Day layout, a batch size and nesting are cards (./plannerActions.ts).

const NEW_PLAN = plannerHref("/planning/new/");
export const SESSION_ID = { type: "string", pattern: "^M[0-9]{8}-[0-9]{6}$", description: "The Day layout's id, as open_manual_plan gives it." } as const;
/** Issues shown to the model: the errors first, then the warnings, at most this many. */
const ISSUES_MAX = 30;

interface ManualSummary { complete_sets_week: number; complete_sets_total: number; late_units: number; late_unit_days: number; issued: number; waste: number; overflow_units: number; days: number }
interface ManualIssue { level: "error" | "warning"; text: string }
interface ManualCheck {
  ok: boolean; errors: number; warnings: number; issues: ManualIssue[]; summary: ManualSummary;
  per_day: { date: string; complete_sets?: number; units?: Record<string, number>; issued?: number; late_units?: number }[];
  compare: { best: string; rows: { measure: string; manual: number; best: number; delta: number; better: string }[] };
}
interface ManualSession {
  session_id: string; best: string;
  days: { date: string; label: string; limit: Record<string, number>; in_week: boolean }[];
  lines: OrderLine[];
  methods: Record<string, { layout: Layout; summary: ManualSummary }>;
  draft: { layout: Layout; saved: string; note: string } | null;
  params: { start_date: string; week_end: string | null };
  inputs: { demand_id: string; start_date: string; priority_first?: string[]; lead_days?: number; per_day_units?: Record<string, number> | null; tracker_id?: string | null; weekly_sheet?: string | null; scenario?: unknown };
  weekly_plan?: { blocked?: unknown[]; warnings?: string[] };
}
interface ManualStatus { running: boolean; ready: boolean; error?: string }

export const readSession = (id: string, signal?: AbortSignal) => planner<ManualSession>(`/api/manual/session?id=${encodeURIComponent(id)}`, { timeoutMs: 60_000, signal });
export const checkLayout = (id: string, layout: Layout, signal?: AbortSignal) => plannerPost<ManualCheck>("/api/manual/check", { session_id: id, layout }, { timeoutMs: 150_000, signal });

/** The saved Day layout, else the automatic plan's (ADR 0073: Batch by model). */
const savedOrBest = (s: ManualSession) =>
  s.draft ? { layout: s.draft.layout, from: "the saved Day layout" } : { layout: s.methods[s.best]?.layout ?? {}, from: `${s.best} (no Day layout saved yet)` };

/** The layout an edit starts from: saved (else the automatic plan), the automatic plan by its name, or nothing; a
 *  method the session did not plan is said in words. */
function baseLayout(s: ManualSession, base: string | undefined): { layout: Layout; from: string } | string {
  if (base === "empty") return { layout: {}, from: "empty" };
  if (!base || base === "saved") return savedOrBest(s);
  return s.methods[base] ? { layout: s.methods[base].layout, from: base } : `This Manual plan has no ${base} plan to start from (it has ${Object.keys(s.methods).join(", ")}).`;
}

/** A check in short for the model: the numbers, the comparison with the automatic plan and the issues, errors first. */
function checkView(c: ManualCheck) {
  const issues = [...c.issues].sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1));
  return {
    ok: c.ok, errors: c.errors, warnings: c.warnings,
    issues: issues.slice(0, ISSUES_MAX).map((i) => `${i.level}: ${i.text}`), ...(issues.length > ISSUES_MAX ? { more_issues: issues.length - ISSUES_MAX } : {}),
    numbers: c.summary,
    against_automatic_plan: { method: c.compare.best, rows: c.compare.rows.map((r) => ({ measure: r.measure, draft: r.manual, automatic: r.best, delta: r.delta, better: r.better })) },
    per_day: c.per_day.map((d) => ({ date: d.date, complete_sets: d.complete_sets, units: d.units, sheets_estimate: d.issued, late_units: d.late_units })),
  };
}

// ---------------------------------------------------------------- open

interface OpenInput extends Omit<RunInput, "day"> { day?: string }

/** The session's inputs as the planner keys them, with the editor's defaults (no tracker, the newest sheet, no
 *  scenario; models first none, as the editor's preview of a weekly plan gives): the same inputs find the same session. */
function sessionBody(input: OpenInput, ctx: ToolCtx, demand_id: string) {
  const b = runBody(input, ctx);
  return { demand_id, start_date: b.start_date, first: b.first, tracker_id: null, lead_days: b.lead_days, sheet: null, per_day_units: b.per_day_units, scenario: null };
}

function openView(s: ManualSession, day?: string): ReadResult {
  const { layout, from } = savedOrBest(s);
  return json({
    session_id: s.session_id,
    inputs: { start_date: s.params.start_date, week_end: s.params.week_end, lead_days: s.inputs.lead_days, per_day_units: s.inputs.per_day_units ?? "30 of each assembly", models_first: s.inputs.priority_first ?? [] },
    days: s.days.map((d) => ({ date: d.date, label: d.label, limit: d.limit, in_week: d.in_week })),
    order_lines: s.lines.map((l) => ({ model: l.model, so: l.so, mo: l.mo, backlog: !!l.backlog, units: l.units, due_first: l.due_first, due_last: l.due_last })),
    automatic_plan: { method: s.best, numbers: s.methods[s.best]?.summary ?? null },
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
  description: "OPENS the person's Manual plan for this week's demand (from Orders): the planner's Manual plan session for these inputs, the same Day layout the Manual editor of New plan shows (made the first time, about a minute; found again after). Returns the session_id, the plan's days with each day's limit, the open order lines (backlog first, with their units per assembly and cut due days), the automatic plan's numbers (by_model, the one way to plan), the saved Day layout per day (null = none yet: an edit starts from the automatic plan), and with day = that day's rows of the Day layout. Use it to start planning WITH the person ('let's plan the week', 'what should go first', 'put order X first'), then change it with edit_day_layout. Writes only the planner's work folder.",
  schema: { type: "object", additionalProperties: false, properties: { ...Object.fromEntries(Object.entries(RUN_PROPS).filter(([k]) => k !== "day")), day: { type: "string", format: "date", description: "Show this day's rows of the Day layout." } } } as ObjectSchema,
  run: guardedPlanner(async (input, ctx) => {
    const signal = ctx.signal;
    const body = sessionBody(input, ctx, await weekDemand(signal));
    const found = await plannerPost<{ session_id: string | null }>("/api/manual/find", body, { signal });
    const id = found.session_id ?? (await plannerPost<{ session_id: string }>("/api/manual/start", body, { timeoutMs: 120_000, signal })).session_id;
    const status = () => planner<ManualStatus>(`/api/manual/status?id=${encodeURIComponent(id)}`, { signal });
    let st = await status();
    if (st.running) await waitWhile(async () => (st = await status()).running, ctx);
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

interface EditInput { session_id: string; base?: string; edits: LayoutEdit[]; note?: string; day?: string }

export const editDayLayout: ReadTool<EditInput> = {
  kind: "read", serial: true, name: "edit_day_layout", title: "Changing the Day layout",
  status: () => "Checking the Day layout on the planner",
  access: "planning.plan",
  description: "CHANGES the person's Manual plan (open_manual_plan) with edits applied in order — move units of an order line between days, set a line's units on a day, move a whole day, put a line first in its day — starting from the saved Day layout (base saved, the default; with no Day layout saved yet the automatic plan), from the automatic plan again (base by_model), or from nothing (base empty). The engine then CHECKS the whole layout (every unit placed, day limits, TN + TC same day, material shortage = errors; late units and backlog not first = warnings) and the Day layout is SAVED (the Manual editor shows it). Returns the check: its errors and warnings in words, the numbers (complete units in the week, late units, sheets estimate, carried past the week) against the automatic plan, and each day. No edits = check the Day layout as it is. An edit that cannot apply (no such line, too few units that day) changes nothing and says why. Nothing is built: propose_build_manual_plan does that, once the person approves.",
  schema: {
    type: "object", additionalProperties: false, required: ["session_id"],
    properties: {
      session_id: SESSION_ID,
      base: { type: "string", enum: ["saved", "empty", ...MANUAL_BASE_METHODS], description: "What the edits start from. Default saved." },
      edits: { type: "array", maxItems: 40, items: EDIT_ITEM, description: "In order. Leave out to check the Day layout as it is." },
      note: { type: "string", maxLength: 300, description: "A short note kept with the Day layout (what the person asked)." },
      day: { type: "string", format: "date", description: "Show this day's rows of the new Day layout." },
    },
  } as ObjectSchema,
  parse(raw) {
    const edits = (raw.edits as Record<string, unknown>[] | undefined) ?? [];
    for (const [i, e] of edits.entries()) {
      const problem = editFieldsProblem(e);
      if (problem) return `Edit ${i + 1} (${String(e.op)}) ${problem}`;
    }
    return { ...(raw as Omit<EditInput, "edits">), edits: edits as LayoutEdit[] };
  },
  run: guardedPlanner(async (input, ctx) => {
    const s = await readSession(input.session_id, ctx.signal);
    const base = baseLayout(s, input.base);
    if (typeof base === "string") return { ok: false, text: `Nothing changed: ${base}` };
    const r = applyLayoutEdits(base.layout, input.edits, s.lines, s.days.map((d) => d.date));
    if ("error" in r) return { ok: false, text: `Nothing changed: ${r.error}` };
    const check = await checkLayout(s.session_id, r.layout, ctx.signal);
    // saved on the stamp it was read at: a layout the editor saved meanwhile is the person's, never written over (409)
    try {
      await plannerPost("/api/manual/save", { session_id: s.session_id, layout: r.layout, note: input.note ?? s.draft?.note ?? "", if_saved: s.draft?.saved ?? null }, { signal: ctx.signal });
    } catch (e) {
      if (e instanceof UserError && /saved by someone else/.test(e.message)) return { ok: false, text: "Nothing saved: the Day layout was saved in the Manual editor while this edit was checked. Open it again (open_manual_plan) and redo the edit on it." };
      throw e;
    }
    return json({
      session_id: s.session_id, started_from: base.from, edits_applied: input.edits.length, saved: true,
      check: checkView(check),
      ...(input.day ? { day: layoutDay(r.layout, input.day) } : {}),
      note: check.ok ? "The Day layout keeps every hard rule: it can be built (propose_build_manual_plan) once the person wants it." : "The Day layout breaks hard rules (errors): it cannot be built until they are fixed — propose edits that fix them.",
    }, [{ label: "New plan (Manual)", href: NEW_PLAN }]);
  }),
};

export const MANUAL_PLAN_TOOLS = [openManualPlan, editDayLayout] as const;
