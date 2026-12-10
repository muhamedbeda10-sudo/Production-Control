import "server-only";
import { UserError } from "@/lib/server/errors";
import { planner, plannerAcceptRefusal, plannerAccepted, plannerPost } from "@/lib/server/plannerApi";
import { NEST_METHODS, NEST_METHOD_LABEL, PLAN_METHODS, PLAN_METHOD_LABEL, releasePasses } from "@/lib/domain/plannerAdvice";
import { proposeTool } from "../actions";
import type { ActionDef } from "./types";
import { PATH, RUN_PROPS, runBody, weekDemand, type Busy, type PlanListRow, type RunInput } from "./planner";

// The planner's changes the assistant may propose — each a card the person
// approves (lib/server/ai/actions.ts), run on the planner as the planning
// screen runs them (Beda, 04-12 Q3, Q11, Q12):
//   - build the week plan with a plan method and a nesting method, nested in
//     the same run (one tap) — never accepted by it;
//   - accept a built plan, only when its release check passes in full.

const TABS = ["planning"] as const;
/** A run's inputs without the day: a build is the whole week. */
const BUILD_PROPS = Object.fromEntries(Object.entries(RUN_PROPS).filter(([k]) => k !== "day"));

interface BuildInput extends Omit<RunInput, "day"> { plan_method: (typeof PLAN_METHODS)[number]; nest_method: (typeof NEST_METHODS)[number] }

const unitsText = (u: Record<string, number> | null) => (u ? Object.entries(u).map(([k, v]) => `${k} ${v}`).join(", ") : "30 complete units of each assembly (the plant's rule)");

/** The plan builder's busy run, in words, or null when it is free. */
async function buildBusy(): Promise<string | null> {
  const b = await planner<Busy>("/api/busy");
  return b.run ? "A plan is being built on the planner now — wait until it finishes, then propose again." : null;
}

const buildPlan: ActionDef<BuildInput> = {
  name: "propose_build_plan", title: "Build the week plan", tabs: TABS,
  description: "PROPOSE building the week's cutting plan from the week's plan in Orders with one plan method and one nesting method — nested in the same run, as Planning → New plan then Generate nesting would. It changes nothing by itself: it shows the person an approval card; the plan is built only when they tap Approve (the card is valid until the end of today, and only while the week's plan in Orders stays the same). The plan is NOT accepted by it — accepting is its own card (propose_accept_plan), once the release check passes. Use when the person asks to build, apply or go with a method (e.g. the winner of compare_plan_methods). A build takes several minutes on the planner.",
  schema: {
    type: "object", additionalProperties: false, required: ["plan_method", "nest_method"],
    properties: {
      plan_method: { type: "string", enum: [...PLAN_METHODS], description: "The plan method." },
      nest_method: { type: "string", enum: [...NEST_METHODS], description: "The nesting method." },
      ...BUILD_PROPS,
    },
  },
  async prepare(input, ctx) {
    const busy = await buildBusy();
    if (busy) return busy;
    const body = runBody(input, ctx);
    const demand_id = await weekDemand(ctx.signal);
    return {
      title: `Build the week plan — ${PLAN_METHOD_LABEL[input.plan_method]} + ${NEST_METHOD_LABEL[input.nest_method]}`,
      summary: "Builds the cutting plan of the week's plan in Orders on the planner, with its nesting, in one run (a few minutes). It is not accepted: accepting is a separate card once its release check passes.",
      changes: [
        { label: "Plan method", after: PLAN_METHOD_LABEL[input.plan_method] },
        { label: "Nesting method", after: NEST_METHOD_LABEL[input.nest_method] },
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
    const busy = await buildBusy();
    if (busy) throw new UserError(busy);
    const r = await plannerPost<{ run_id: string }>("/api/run/start", {
      ...snapshot, mode: "auto", per_day: 0, nesting: true, weights: "balanced", scenario: null, nest_settings: null,
      plan_method: input.plan_method, nest_method: input.nest_method,
    }, { timeoutMs: 120_000 });
    return `Plan build ${r.run_id} started for ${by.name} (${PLAN_METHOD_LABEL[input.plan_method]} + ${NEST_METHOD_LABEL[input.nest_method]}, nested). It takes a few minutes; it shows in Planning → Plans when done.`;
  },
};

/** A built plan as the planner lists it, or null. */
async function listed(path: string): Promise<PlanListRow | null> {
  return (await planner<PlanListRow[]>("/api/plans")).find((p) => p.path === path) ?? null;
}

const acceptPlan: ActionDef<{ path: string }> = {
  name: "propose_accept_plan", title: "Accept a plan", tabs: TABS,
  description: "PROPOSE accepting a built, nested cutting plan as the plan being cut: its units become the open demand recorded on the machines, and the backlog it took is settled. It changes nothing by itself: it shows the person an approval card; the plan is accepted only when they tap Approve, and only while the plan stays as it is. Offered only for a plan the app built whose release check passes in full — otherwise say which items fail (get_planner_plan).",
  schema: { type: "object", additionalProperties: false, required: ["path"], properties: { path: PATH } },
  async prepare(input) {
    const p = await listed(input.path);
    if (!p) return `There is no built plan at ${input.path} — list them with get_planner_plans.`;
    if (!p.app_run) return "Only a plan built by the planner app can be accepted.";
    if (!releasePasses(p.check)) return `Its release check does not pass in full (${p.check?.passed ?? 0}/${p.check?.total ?? 0}, ${p.check?.verdict ?? "no check"}) — it cannot be accepted. Read the failed items with get_planner_plan.`;
    // a plan without nesting is a preview and is never accepted (the planner's rule) — known from its build's row
    const [status, accepted, refused] = await Promise.all([
      planner<{ runs?: { excel?: string; nesting?: string }[] }>("/api/run/status"), plannerAccepted(input.path), plannerAcceptRefusal(input.path),
    ]);
    const run = status.runs?.find((r) => r.excel === input.path);
    if (run && run.nesting !== "yes") return "This plan has no nesting yet — it is a preview and cannot be accepted. Propose building it with its nesting (propose_build_plan), or Generate nesting on it in Planning → Plans.";
    if (accepted === true) return "This plan is already accepted.";
    if (refused) return `It cannot be accepted now: ${refused}`;
    return {
      title: `Accept ${p.name}`,
      summary: "The plan becomes the plan being cut: its units are the open demand the machines record against, and the backlog it took is settled.",
      changes: [
        { label: "Plan", after: p.name },
        { label: "Release check", after: `${p.check?.passed}/${p.check?.total} passed — ${p.check?.verdict}` },
        { label: "Status", before: "Built", after: "Accepted" },
      ],
      risk: "high",
      snapshot: { path: p.path, mtime: p.mtime, verdict: p.check?.verdict ?? null },
    };
  },
  async recheck(input, snapshot) {
    const [p, refused] = await Promise.all([listed(input.path), plannerAcceptRefusal(input.path)]);
    if (!p) return "The plan is not there any more.";
    if (p.mtime !== snapshot.mtime) return "The plan was built again since the card was made.";
    if (!releasePasses(p.check)) return "Its release check no longer passes in full.";
    return refused;
  },
  async execute(input, by) {
    const r = await plannerPost<{ recorded?: number; carried?: number; conflicts?: number }>("/api/plan/accept", { path: input.path }, { timeoutMs: 120_000 });
    const conflicts = r.conflicts ? `; ${r.conflicts} backlog conflicts wait for a choice in Planning → Plans` : "";
    return `Accepted by ${by.name}: ${r.recorded ?? 0} rows of units recorded as the open demand, ${r.carried ?? 0} backlog rows carried${conflicts}.`;
  },
};

export const PLANNER_ACTION_TOOLS = [proposeTool(buildPlan), proposeTool(acceptPlan)] as const;
