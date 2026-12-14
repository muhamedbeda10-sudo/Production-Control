import "server-only";
import { UserError } from "@/lib/server/errors";
import { prisma } from "@/lib/db";
import { actorOf } from "@/lib/server/access";
import { importPlannerPlan, planImportText } from "@/lib/server/cutPlan";
import { planner, plannerAcceptRefusal, plannerAccepted, plannerBadNestDays, plannerPost, plannerReplan } from "@/lib/server/plannerApi";
import { engineDayLabel, fitRefusal, LEAD_DAYS, NEST_METHOD_LABEL, PLAN_METHODS, PLAN_METHOD_LABEL, planLineText, releasePasses, type FitSettings } from "@/lib/domain/plannerAdvice";
import { layoutDays, layoutKey, tidyLayout } from "@/lib/domain/dayLayout";
import { proposeTool } from "../actions";
import type { ActionDef } from "./types";
import { FIT_PROP, fitFor, NO_BATCH_STUDY, PATH, readBatchStudy, RUN_PROPS, runBody, weekDemand, type Busy, type PlanListRow, type RunInput } from "./planner";
import { checkLayout, SESSION_ID, readSession } from "./manualPlan";

// The planner's changes the assistant may propose — each a card the person
// approves (lib/server/ai/actions.ts), run on the planner as the planning
// screen runs them (Beda, 04-12 Q3, Q11, Q12):
//   - build the week plan with a plan method and a nesting method, nested in
//     the same run (one tap) — never accepted by it;
//   - accept a built plan, only when its release check passes in full;
//   - (#504, ADR 0058) build the plan from the person's saved Day layout (the Manual plan
//     session the chat edits), rebuild a plan with their batch sizes, nest
//     chosen days of a built plan;
//   - (#518, ADR 0072) plan an accepted Fit-the-nesting plan again from the
//     recorded production: the plan keeps the day being cut, a new plan is
//     built for the rest — accepted on its own card, which says what it takes over.

const TABS = ["planning"] as const;
/** A run's inputs without the day: a build is the whole week. */
const BUILD_PROPS = Object.fromEntries(Object.entries(RUN_PROPS).filter(([k]) => k !== "day"));

interface BuildInput extends Omit<RunInput, "day"> { plan_method: (typeof PLAN_METHODS)[number]; fit?: FitSettings }

const unitsText = (u: Record<string, number> | null) => (u ? Object.entries(u).map(([k, v]) => `${k} ${v}`).join(", ") : "30 complete units of each assembly (the plant's rule)");

/** The plan builder's busy run, in words, or null when it is free. */
async function buildBusy(): Promise<string | null> {
  const b = await planner<Busy>("/api/busy");
  return b.run ? "A plan is being built on the planner now — wait until it finishes, then propose again." : null;
}

/** Approved while another build runs: refused with the reason. */
async function assertFree(): Promise<void> {
  const busy = await buildBusy();
  if (busy) throw new UserError(busy);
}

const buildPlan: ActionDef<BuildInput> = {
  name: "propose_build_plan", title: "Build the week plan", tabs: TABS,
  description: `PROPOSE building the week's cutting plan from the week's plan in Orders with one plan method — nested in the same run (${NEST_METHOD_LABEL}, the one way to nest), as Planning → New plan then Generate nesting would. It changes nothing by itself: it shows the person an approval card; the plan is built only when they tap Approve (the card is valid until the end of today, and only while the week's plan in Orders stays the same). The plan is NOT accepted by it — accepting is its own card (propose_accept_plan), once the release check passes. Use when the person asks to build, apply or go with a method (e.g. the winner of compare_plan_methods). A build takes several minutes on the planner.`,
  schema: {
    type: "object", additionalProperties: false, required: ["plan_method"],
    properties: {
      plan_method: { type: "string", enum: [...PLAN_METHODS], description: "The plan method." },
      fit: FIT_PROP,
      ...BUILD_PROPS,
    },
  },
  async prepare(input, ctx) {
    const wrong = fitRefusal(input.plan_method, input.fit);
    if (wrong) return wrong;
    const busy = await buildBusy();
    if (busy) return busy;
    const demand_id = await weekDemand(ctx.signal);
    const fit = await fitFor(input, demand_id, ctx.signal);       // ADR 0067: the card shows the sheets a day it builds with; ADR 0069: and the plan's own inputs
    if (typeof fit === "string") return fit;
    const body = { ...runBody(input, ctx), ...fit };
    return {
      title: `Build the week plan — ${PLAN_METHOD_LABEL[input.plan_method]} + ${NEST_METHOD_LABEL}`,
      summary: "Builds the cutting plan of the week's plan in Orders on the planner, with its nesting, in one run (a few minutes). It is not accepted: accepting is a separate card once its release check passes.",
      changes: [
        { label: "Plan method", after: PLAN_METHOD_LABEL[input.plan_method] },
        ...(body.fit ? [
          { label: "Sheets a day", after: `${body.fit.sheets_per_day} net sheets; a day under them cuts later units ahead, over the units per day` },
          { label: "Program change", after: `${body.fit.change_min} minutes (shown per day, it limits nothing)` },
          ...(body.fit.orders_first ? [{ label: "Orders first", after: `${body.fit.orders_first.map(planLineText).join("; ")} (before everything else, the backlog too, in this order)` }] : []),
          ...(body.fit.oven_days ? [{ label: "Oven days for this plan", after: `${body.fit.oven_days.map((l) => `${planLineText(l)} = ${l.day}`).join("; ")} (this plan only: the weekly sheet does not change)` }] : []),
        ] : []),
        { label: "Nesting", after: NEST_METHOD_LABEL },
        { label: "First cutting day", after: body.start_date },
        { label: "Models first", after: body.first.length ? body.first.join(", ") : "none" },
        { label: "Cutting due", after: `${body.lead_days} days before the oven day` },
        { label: "Units per day", after: unitsText(body.per_day_units) },
      ],
      risk: "low",
      snapshot: { demand_id, ...body },
    };
  },
  async recheck(_input, snapshot) {
    // the week's plan as Orders has it now — the same file while it is the same plan
    return (await weekDemand()) === snapshot.demand_id ? null : "The week's plan in Orders changed since the card was made.";
  },
  async execute(input, by, snapshot) {
    await assertFree();
    const r = await plannerPost<{ run_id: string }>("/api/run/start", {
      ...snapshot, nest_settings: null, nesting: true, scenario: null,
      plan_method: input.plan_method,
    }, { timeoutMs: 120_000 });
    return `Plan build ${r.run_id} started for ${by.name} (${PLAN_METHOD_LABEL[input.plan_method]} + ${NEST_METHOD_LABEL}, nested). It takes a few minutes; it shows in Planning → Plans when done.`;
  },
};

/** A built plan as the planner lists it, or null. */
async function listed(path: string): Promise<PlanListRow | null> {
  return (await planner<PlanListRow[]>("/api/plans")).find((p) => p.path === path) ?? null;
}

/** A built plan, or why a card cannot be made on it. */
async function builtPlan(path: string): Promise<PlanListRow | string> {
  return (await listed(path)) ?? `There is no built plan at ${path} — list them with get_planner_plans.`;
}

/** A card made on a built plan: out of date once the plan is gone or built again. */
async function planUnchanged(input: { path: string }, snapshot: Record<string, unknown>): Promise<string | null> {
  const p = await listed(input.path);
  return !p ? "The plan is not there any more." : p.mtime !== snapshot.mtime ? "The plan was built again since the card was made." : null;
}

const acceptPlan: ActionDef<{ path: string }> = {
  name: "propose_accept_plan", title: "Accept a plan", tabs: TABS,
  description: "PROPOSE accepting a built cutting plan, with or without its nesting (ADR 0046: the plan first, the nesting after it), as the plan being cut: its units become the open demand recorded on the machines, and the backlog it took is settled. It changes nothing by itself: it shows the person an approval card; the plan is accepted only when they tap Approve, and only while the plan stays as it is. Offered only for a plan the app built whose release check passes in full — otherwise say which items fail (get_planner_plan).",
  schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH } },
  async prepare(input) {
    const p = await listed(input.path);
    if (!p) return `There is no built plan at ${input.path} — list them with get_planner_plans.`;
    if (!p.app_run) return "Only a plan built by the planner app can be accepted.";
    if (!releasePasses(p.check)) return `Its release check does not pass in full (${p.check?.passed ?? 0}/${p.check?.total ?? 0}, ${p.check?.verdict ?? "no check"}) — it cannot be accepted. Read the failed items with get_planner_plan.`;
    // ADR 0046: with or without nesting; the planner refuses a nesting build itself (the plan it was made on is accepted)
    const [accepted, refused, bad, rp] = await Promise.all([
      plannerAccepted(input.path), plannerAcceptRefusal(input.path), plannerBadNestDays(input.path), plannerReplan(input.path).catch(() => null),
    ]);
    if (accepted === true) return "This plan is already accepted.";
    if (refused) return `It cannot be accepted now: ${refused}`;
    const of = rp?.of ?? null;      // ADR 0072: a re-plan says what it takes over and what it moved, here as on the planning screen
    const moved = of?.moved?.totals;
    return {
      title: `Accept ${p.name}`,
      summary: "The plan becomes the plan being cut: its units are the open demand the machines record against, and the backlog it took is settled.",
      changes: [
        { label: "Plan", after: p.name },
        { label: "Release check", after: `${p.check?.passed}/${p.check?.total} passed — ${p.check?.verdict}` },
        // ADR 0067: a Fit-the-nesting plan's days that would nest badly are named before Accept, here as on the planning screen
        ...(bad ?? []).map((w) => ({ label: "Would nest badly", after: w })),
        ...(of ? [{ label: "Re-plan", after: `Plan ${of.plan} keeps ${of.frozen_day} and the days before it; this plan takes the rest of its units and is the one being cut from ${of.first_day}` }] : []),
        ...(moved ? [{ label: "What it moved", after: `${moved.lines} order lines against that plan's later days: ${moved.sooner} end sooner, ${moved.later} end later; ${moved.more_units} units not cut planned again, ${moved.fewer_units} cut ahead left out` }] : []),
        { label: "Status", before: "Built", after: "Accepted" },
      ],
      risk: "high",
      snapshot: { path: p.path, mtime: p.mtime, verdict: p.check?.verdict ?? null, ...(of ? { replan_first_day: of.first_day } : {}) },
    };
  },
  async recheck(input, snapshot) {
    const [p, refused] = await Promise.all([listed(input.path), plannerAcceptRefusal(input.path)]);
    if (!p) return "The plan is not there any more.";
    if (p.mtime !== snapshot.mtime) return "The plan was built again since the card was made.";
    if (!releasePasses(p.check)) return "Its release check no longer passes in full.";
    return refused;
  },
  async execute(input, by, snapshot) {
    const r = await plannerPost<{ recorded?: number; carried?: number; conflicts?: number }>("/api/plan/accept", { path: input.path }, { timeoutMs: 120_000 });
    const conflicts = r.conflicts ? `; ${r.conflicts} backlog conflicts wait for a choice in Planning → Plans` : "";
    // ADR 0072: a re-plan comes onto the machines on its first day, not before (the plan it re-planned keeps the day before)
    const machines = snapshot.replan_first_day ? ` It is a re-plan: bring it onto the machines (Machine plan → From Planning) on ${String(snapshot.replan_first_day)}, its first day, not before.` : "";
    return `Accepted by ${by.name}: ${r.recorded ?? 0} rows of units recorded as the open demand, ${r.carried ?? 0} backlog rows carried${conflicts}.${machines}`;
  },
};

// ---------------------------------------------------------------- #633 an accepted plan onto the machines

const planOnMachines: ActionDef<{ path: string }> = {
  name: "propose_plan_on_machines", title: "Bring a plan onto the machines", access: "machinePlan.import",
  description: "PROPOSE bringing an ACCEPTED plan into the Machine plan (TR), as Machine plan → From Planning does: its lines go on the machines of their plan codes, and the older plans of its days are closed (their cut pieces carried). A re-plan comes in only after the day the plan it re-planned keeps. It changes nothing by itself: it shows the person an approval card; brought in only when they tap Approve, as them.",
  schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH } },
  async prepare(input) {
    const p = await builtPlan(input.path);
    if (typeof p === "string") return p;
    if ((await plannerAccepted(input.path)) !== true) return "Only an accepted plan comes onto the machines: accept it first (propose_accept_plan).";
    const on = await prisma.cutPlan.findFirst({ where: { plannerPath: input.path }, select: { active: true } });
    if (on?.active) return `${p.name} is on the machines already.`;
    return {
      title: `Bring ${p.name} onto the machines`,
      summary: "As Machine plan → From Planning: its lines on their machines, the papers tick them; older plans of its days are closed (read-only).",
      changes: [{ label: "Machine plan", before: on ? "taken off before" : "not on the machines", after: p.name }],
      risk: "high",
      snapshot: { mtime: p.mtime },
    };
  },
  recheck: planUnchanged,
  async execute(input, by) {
    return `${planImportText(await importPlannerPlan(input.path, actorOf(by).name))} — by ${by.name} through the API.`;
  },
};

// ---------------------------------------------------------------- #518 (ADR 0072) an accepted plan planned again

const replanPlan: ActionDef<{ path: string }> = {
  name: "propose_replan_plan", title: "Re-plan from recorded production", access: "planning.plan",
  description: "PROPOSE planning an ACCEPTED plan of the method Fit the nesting again from the recorded production (ADR 0072), as Planning → the plan → Re-plan does: the plan keeps the day being cut (or its next day when today is not one of its days) and every day before it; a NEW plan is built from the next working day for the units it has not cut and does not keep, with the same method, settings and weekly sheet, the actual cuts read again first, without nesting. It changes nothing by itself: it shows the person an approval card; the re-plan is built only when they tap Approve (a few minutes), and nothing changes on the machines until that new plan is accepted on its own card (propose_accept_plan), after reading what it moved (get_plan_replan). Use when the person says production fell behind or ran ahead of the accepted plan and asks to re-plan or re-schedule the rest. Read get_plan_replan first: it says whether the plan can be planned again and why not.",
  schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH } },
  async prepare(input) {
    const [busy, p] = await Promise.all([buildBusy(), builtPlan(input.path)]);
    if (busy) return busy;
    if (typeof p === "string") return p;
    const r = await plannerReplan(input.path);
    if (!r.ok || !r.frozen_day || !r.first_day) return `This plan cannot be planned again now: ${r.reason ?? "the planner refuses it"}`;
    const units = Object.entries(r.units ?? {}).filter(([, n]) => n > 0).map(([a, n]) => `${a} ${n}`).join(", ");
    return {
      title: `Re-plan ${p.name}`,
      summary: "Builds a new plan of what this plan has not cut, from the recorded production (a few minutes, no nesting). This plan keeps the day being cut and the days before it. Nothing changes until the new plan is accepted.",
      changes: [
        { label: "Plan", after: p.name },
        { label: "It keeps", after: `${r.frozen_day} and every day before it` },
        { label: "The new plan starts", after: r.first_day },
        { label: "Units to plan again", after: units ? `${units} by the cuts last read (they are read again at the build)` : "Read at the build" },
        { label: "Method and settings", after: "The plan's own: Fit the nesting, its sheets a day, orders first and typed oven days, the same weekly sheet" },
      ],
      risk: "low",
      snapshot: { path: p.path, mtime: p.mtime, frozen_day: r.frozen_day },
    };
  },
  async recheck(input, snapshot) {
    const gone = await planUnchanged(input, snapshot);
    if (gone) return gone;
    const r = await plannerReplan(input.path);
    if (!r.ok) return r.reason ?? "The planner refuses the re-plan now.";
    return r.frozen_day === snapshot.frozen_day ? null : "The day the plan keeps changed since the card was made.";
  },
  async execute(input, by) {
    await assertFree();
    const r = await plannerPost<{ run_id: string }>("/api/plan/replan", { path: input.path }, { timeoutMs: 120_000 });
    return `Re-plan ${r.run_id} started for ${by.name}. It takes a few minutes and shows in Planning → Plans when done; read what it moved with get_plan_replan before proposing to accept it.`;
  },
};

// ---------------------------------------------------------------- #504 the person's Manual plan, batch sizes, nesting by day

interface DraftBuildInput { session_id: string; nesting?: boolean }

/** The saved Day layout of a session, as a card is made on it and run: the layout and its key (a save of the same
 *  layout, a check with no edit, leaves the card valid). */
async function savedLayout(id: string) {
  const s = await readSession(id);
  if (!s.draft) return null;
  const layout = tidyLayout(s.draft.layout); // the editor may keep empty days and rows: the card counts what is cut
  return { s, layout, key: layoutKey(layout) };
}

const buildManualPlan: ActionDef<DraftBuildInput> = {
  name: "propose_build_manual_plan", title: "Build the plan from the Day layout", access: "planning.plan",
  description: "PROPOSE building the week's cutting plan from the person's saved Day layout (open_manual_plan / edit_day_layout) as a Manual plan: the days and units exactly as the Day layout holds them, on the inputs the Day layout was made for, without nesting by default (ADR 0046: plan first, nesting after, day by day with propose_nest_days). It changes nothing by itself: it shows the person an approval card; the plan is built only when they tap Approve, and only while the Day layout and the week's plan in Orders stay as they were. Refused while the engine's check of the Day layout has errors. The plan is NOT accepted by it (propose_accept_plan, once its release check passes).",
  schema: {
    type: "object", additionalProperties: false, required: ["session_id"],
    properties: { session_id: SESSION_ID, nesting: { type: "boolean", description: "true = nest every day in the same run (minutes per day). Default false." } },
  },
  async prepare(input) {
    const [busy, d, demand] = await Promise.all([buildBusy(), savedLayout(input.session_id), weekDemand()]);
    if (busy) return busy;
    if (!d) return "There is no saved Day layout yet: change it with edit_day_layout first (that saves it).";
    if (demand !== d.s.inputs.demand_id) return "The week's plan in Orders changed since this Manual plan was made: open it again with open_manual_plan.";
    const c = await checkLayout(d.s.session_id, d.layout);
    if (!c.ok) return `The Day layout breaks ${c.errors} hard rule(s), so it cannot be built: ${c.issues.filter((i) => i.level === "error").slice(0, 8).map((i) => i.text).join(" | ")}`;
    const days = layoutDays(d.layout);
    const nest = !!input.nesting;
    return {
      title: `Build the plan from your Day layout — ${days.length} days${nest ? ", nested" : ""}`,
      summary: "Builds the week's cutting plan on the planner exactly as your Day layout holds it (Manual plan). It is not accepted: accepting is a separate card once its release check passes.",
      changes: [
        { label: "Plan method", after: "Manual (your Day layout)" },
        { label: "Days", after: `${days[0]?.date ?? "-"} to ${days.at(-1)?.date ?? "-"} (${days.length})` },
        { label: "Complete units in the week", after: String(c.summary.complete_sets_week) },
        { label: "Late units", after: String(c.summary.late_units) },
        { label: "Sheets (estimate)", after: String(c.summary.issued) },
        { label: "Carried past the week", after: String(c.summary.overflow_units) },
        { label: "Warnings", after: String(c.warnings) },
        { label: "Nesting", after: nest ? NEST_METHOD_LABEL : "Later, day by day" },
      ],
      risk: "low",
      snapshot: { session_id: d.s.session_id, key: d.key, demand_id: d.s.inputs.demand_id },
    };
  },
  async recheck(input, snapshot) {
    const [d, demand] = await Promise.all([savedLayout(input.session_id), weekDemand()]);
    if (!d || d.key !== snapshot.key) return "The Day layout changed since the card was made.";
    return demand === snapshot.demand_id ? null : "The week's plan in Orders changed since the card was made.";
  },
  async execute(input, by, snapshot) {
    await assertFree();
    const d = await savedLayout(input.session_id);
    if (!d || d.key !== snapshot.key) throw new UserError("The Day layout changed since the card was made.");
    const i = d.s.inputs;
    const r = await plannerPost<{ run_id: string }>("/api/run/start", {
      nest_settings: null, demand_id: i.demand_id, start_date: i.start_date, first: i.priority_first ?? [], tracker_id: i.tracker_id ?? null,
      lead_days: i.lead_days ?? LEAD_DAYS, sheet: i.weekly_sheet ?? null, per_day_units: i.per_day_units ?? null,
      scenario: i.scenario ?? null, nesting: !!input.nesting, plan_method: "manual",
      manual_days: d.layout,
    }, { timeoutMs: 120_000 });
    return `Plan build ${r.run_id} started for ${by.name} from the Day layout (Manual${input.nesting ? ", nested" : ""}). It shows in Planning → Plans when done.`;
  },
};

interface BatchInput { path: string; picks: { model: string; k: number }[] }

const batchSizes: ActionDef<BatchInput> = {
  name: "propose_batch_sizes", title: "Rebuild a plan with batch sizes", access: "planning.plan",
  description: "PROPOSE building a built plan again with the person's batch size (units cut as one kit) for some models (D211; k 0 = back to the best size): the same demand, days, method and backlog, as a new plan without nesting. It changes nothing by itself: it shows the person an approval card; the plan is built only when they tap Approve, and only while the plan stays as it is. Read the options first with get_plan_batch_options.",
  schema: {
    type: "object", additionalProperties: false, required: ["path", "picks"],
    properties: {
      path: PATH,
      picks: { type: "array", minItems: 1, maxItems: 40, items: { type: "object", additionalProperties: false, required: ["model", "k"], properties: { model: { type: "string", maxLength: 40 }, k: { type: "integer", minimum: 0, maximum: 30, description: "Units per batch; 0 = the best." } } } },
    },
  },
  async prepare(input) {
    const [busy, p, b] = await Promise.all([buildBusy(), builtPlan(input.path), readBatchStudy(input.path)]);
    if (busy) return busy;
    if (typeof p === "string") return p;
    if (!b.available) return NO_BATCH_STUDY;
    const byModel = new Map((b.models ?? []).map((m) => [m.model, m]));
    const changes = [];
    for (const pick of input.picks) {
      const m = byModel.get(pick.model);
      if (!m) return `${pick.model} is not a model of this plan.`;
      const top = Math.min(m.units, 30);
      if (pick.k > top) return `${pick.model}: the batch size must be 1 to ${top} (0 = the best).`;
      changes.push({ label: pick.model, before: String(m.used_k ?? m.best_k), after: pick.k ? String(pick.k) : `best (${m.best_k})` });
    }
    return {
      title: `Rebuild ${p.name} with your batch sizes`,
      summary: "Builds the plan again with these batch sizes, as a new plan (no nesting). The plan you have stays as it is.",
      changes, risk: "low", snapshot: { path: p.path, mtime: p.mtime },
    };
  },
  recheck: planUnchanged,
  async execute(input, by) {
    await assertFree();
    const r = await plannerPost<{ run_id: string }>("/api/plan/batch", { path: input.path, picks: Object.fromEntries(input.picks.map((x) => [x.model, x.k])) }, { timeoutMs: 120_000 });
    return `Plan build ${r.run_id} started for ${by.name} with the new batch sizes. It shows in Planning → Plans when done.`;
  },
};

interface NestInput { path: string; days?: string[] }

interface PlanDays { days: string[] }

const nestDays: ActionDef<NestInput> = {
  name: "propose_nest_days", title: "Nest days of a plan", access: "planning.plan",
  description: "PROPOSE nesting chosen days of a built plan (accepted or not), as Planning → the plan → Generate nesting does (ADR 0046): each day keeps its units; a day's nesting may pull pieces of later days ahead. It changes nothing by itself: it shows the person an approval card; the nesting runs only when they tap Approve (minutes per day), and only while the plan stays as it is. Without days, every day of the plan. Read the result after with get_planner_plans then get_plan_nest_use on the new nesting build.",
  schema: {
    type: "object", additionalProperties: false, required: ["path"],
    properties: { path: PATH, days: { type: "array", minItems: 1, maxItems: 14, items: { type: "string", format: "date" }, description: "The plan's days to nest (YYYY-MM-DD)." } },
  },
  async prepare(input) {
    const [busy, p] = await Promise.all([buildBusy(), builtPlan(input.path)]);
    if (busy) return busy;
    if (typeof p === "string") return p;
    if (!p.app_run) return "Only a plan built by the planner app can be nested here.";
    const plan = await planner<PlanDays>(`/api/plan?path=${encodeURIComponent(input.path)}`, { timeoutMs: 120_000 });
    const missing = (input.days ?? []).filter((d) => !plan.days.includes(engineDayLabel(d) ?? d));
    if (missing.length) return `${missing.join(", ")} ${missing.length > 1 ? "are not days" : "is not a day"} of this plan (its days: ${plan.days.join(", ")}).`;
    return {
      title: `Nest ${input.days?.length ? input.days.join(", ") : "every day"} of ${p.name}`,
      summary: "Nests the chosen days of the plan on the planner (a few minutes a day). The plan's days and units stay as they are.",
      changes: [
        { label: "Plan", after: p.name },
        { label: "Days", after: input.days?.length ? input.days.join(", ") : `every day (${plan.days.length})` },
        { label: "Nesting", after: NEST_METHOD_LABEL },
      ],
      risk: "low",
      snapshot: { path: p.path, mtime: p.mtime },
    };
  },
  recheck: planUnchanged,
  async execute(input, by) {
    await assertFree();
    const r = await plannerPost<{ run_id: string }>("/api/plan/nest", { path: input.path, days: input.days ?? null }, { timeoutMs: 120_000 });
    return `Nesting ${r.run_id} started for ${by.name}${input.days?.length ? ` (${input.days.join(", ")})` : ""}. It shows in Planning → Plans when done.`;
  },
};

export const PLANNER_ACTION_TOOLS = [proposeTool(buildPlan), proposeTool(acceptPlan), proposeTool(replanPlan), proposeTool(planOnMachines), proposeTool(buildManualPlan), proposeTool(batchSizes), proposeTool(nestDays)] as const;
