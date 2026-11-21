import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getWhatIfInputs } from "@/lib/server/whatif";
import { defaultScenario, optimizeQueueWithin, simulate, type Scenario, type WhatIfInputs, type WhatIfResult } from "@/lib/domain/whatif";
import { describeScenario, knobsOfScenario, kpisOf, loadScenario, scenarioCost, scenarioName, withKnobs, type ScenarioKnobs } from "@/lib/domain/whatifScenario";
import { describePlan, planForDeadlines } from "@/lib/domain/deadlinePlan";
import type { ArraySchema, ObjectSchema } from "@/lib/domain/aiInput";
import { type ReadTool, type ToolCtx } from "./types";

// The what-if engine, run by the assistant alone (there is no Simulator
// screen): run a scenario — workers added or taken away, Fridays, stoppages,
// material holds, split batches, jobs rushed to the front, the queue
// optimised — against today's open jobs; keep one as the chat's working
// scenario, what the next what-if builds on (nothing in the plant moves, so
// no card); keep one under a name for everyone (What-if — save and delete
// scenarios); and, for an admin, make one THE run order every worklist
// follows. Saving and the run order go through the app's own actions as the
// person; each is undone by putting back what was there.

const TABS = ["simulate"] as const;
/** The largest working scenario a chat keeps, as JSON — room for an edited
 *  queue of some 1500 orders, far beyond the plant's open book. */
const MAX_KEPT_CHARS = 200_000;

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, k) => x === b[k]);

/** A scenario as a chat keeps it: its job order only when someone changed it
 *  (else the day's own order is used when it is read again, so an order
 *  imported tomorrow takes its place by its due day), and nothing at all
 *  when it is the plant as it stands. */
export function keptForm(inputs: WhatIfInputs, scenario: Scenario): Scenario | null {
  const d = defaultScenario(inputs);
  const queueChanged = !sameList(scenario.queue, d.queue);
  const kept: Scenario = { ...scenario, queue: queueChanged ? scenario.queue : [] };
  const plain = !queueChanged && scenario.workFridays === d.workFridays && scenario.shiftHours === d.shiftHours
    && Object.values(scenario.workersDelta).every((v) => v === 0)
    && Object.keys(scenario.splits).length === 0 && Object.keys(scenario.holds).length === 0 && scenario.downtimes.length === 0;
  return plain ? null : kept;
}

/** Keep a scenario as the chat's working one — on the person's own chat,
 *  and for the calls after this one; what is wrong, or null. */
async function keepOnChat(inputs: WhatIfInputs, scenario: Scenario, ctx: ToolCtx): Promise<string | null> {
  if (!ctx.working || ctx.conversationId === null) return "A working scenario is kept only in a chat the person is in.";
  const kept = keptForm(inputs, scenario);
  if (kept && JSON.stringify(kept).length > MAX_KEPT_CHARS) return "This scenario is too large to keep on the chat — narrow its holds, splits or job order.";
  const row = await prisma.aiConversation.updateMany({ where: { id: ctx.conversationId, userId: ctx.user.id }, data: { scenario: kept === null ? Prisma.DbNull : (kept as unknown as Prisma.InputJsonValue) } });
  if (row.count === 0) return "This chat is not there any more.";
  ctx.working.scenario = kept;
  return null;
}

/** How long the queue optimiser may search inside one request. */
const OPTIMIZE_MS = 8000;

const DAY = { type: "string", format: "date" } as const;
const WORKERS = { type: "integer", minimum: -500, maximum: 500 } as const;
const JOB = { type: "string", minLength: 3, maxLength: 120, description: "A job: \"MO|ITEM\", as simulate_scenario lists them." } as const;

export const KNOB_PROPS: ObjectSchema["properties"] = {
  saved: { type: "string", minLength: 1, maxLength: 60, description: "Start from this saved scenario (its exact name — list_scenarios). Leave out to start from the plant as it stands." },
  workersDelta: {
    type: "object",
    properties: { Cut: WORKERS, Welding: WORKERS, ShotBlast: WORKERS, Painting: WORKERS },
    additionalProperties: false,
    description: "Workers added (+) or taken away (−) per department (Cut = Fabrication).",
  },
  shiftHours: { type: "number", minimum: 1, maximum: 24, description: "Man-hours one worker adds a working day (11 unless the person says otherwise)." },
  workFridays: { type: "boolean", description: "true = Fridays become working days." },
  downtimes: {
    type: "array",
    maxItems: 20,
    items: { type: "object", properties: { stage: { type: "string", enum: ["cut", "weld", "finish"] }, fromISO: DAY, toISO: DAY }, required: ["stage", "fromISO", "toISO"], additionalProperties: false },
    description: "Stoppages — nothing passes the station from the first day to the last (inclusive). cut = Fabrication, weld = Welding, finish = Shot Blast and Painting. Replaces the starting scenario's stoppages.",
  },
  holds: {
    type: "array",
    maxItems: 100,
    items: { type: "object", properties: { job: JOB, untilISO: DAY }, required: ["job", "untilISO"], additionalProperties: false },
    description: "Material holds — the job cannot start before the day its material arrives. Replaces the starting scenario's holds.",
  },
  splits: {
    type: "array",
    maxItems: 100,
    items: {
      type: "object",
      properties: { job: JOB, batches: { type: "array", minItems: 2, maxItems: 10, items: { type: "integer", minimum: 1, maximum: 100000 } } },
      required: ["job", "batches"],
      additionalProperties: false,
    },
    description: "Split a job's pieces into batches, the first rushed ahead with the pieces closest to done; the batches add up to the pieces the job still owes. Replaces the starting scenario's splits.",
  },
  first: {
    type: "array",
    maxItems: 100,
    items: { type: "string", minLength: 1, maxLength: 120 },
    description: "Work these first, in this order: a job \"MO|ITEM\", a batch \"MO|ITEM#1\", or an MO (all of its jobs).",
  } satisfies ArraySchema,
};

const OPTIMIZE = { type: "boolean", description: "Reorder the queue for the fewest late jobs, then the least lateness (the optimiser). Not with first." } as const;

export const FROM = {
  type: "string",
  enum: ["chat", "plant"],
  description:
    "What it starts from: chat (the default) = this chat's working scenario (keep_scenario keeps one), else the plant; plant = the plant as it stands, nothing turned. Not with saved.",
} as const;

interface KnobInput extends ScenarioKnobs {
  saved?: string;
}

/** A scenario that may start from the chat's working one. */
export interface StartInput extends KnobInput {
  from?: "chat" | "plant";
  optimize?: boolean;
}

/** The input's knobs, apart from the starting scenario's name. */
function knobsOf(i: KnobInput): ScenarioKnobs {
  return {
    workersDelta: i.workersDelta, shiftHours: i.shiftHours, workFridays: i.workFridays,
    downtimes: i.downtimes, holds: i.holds, splits: i.splits, first: i.first,
  };
}

export function parseStartInput(r: Record<string, unknown>): StartInput | string {
  if (r.optimize === true && Array.isArray(r.first) && r.first.length > 0) return "Either rush jobs with first, or let optimize order the queue — not both.";
  if (r.saved !== undefined && r.from !== undefined) return "Start from a saved scenario (saved), or from the chat's or the plant (from) — not both.";
  return r as unknown as StartInput;
}

/** The chat's working scenario a call starts from — null when it starts
 *  from a saved one or the plant, or there is none (an automation, a chat
 *  that has kept none). */
export function workingStart(i: StartInput, ctx: ToolCtx): unknown {
  return i.saved || i.from === "plant" ? null : (ctx.working?.scenario ?? null);
}

interface Built {
  inputs: WhatIfInputs;
  scenario: Scenario;
  /** The saved scenario it started from, as stored — null from the plant as it stands or the chat's. */
  from: unknown;
  /** What it started from, in words. */
  start: string;
}

/** The scenario the input names: its starting point (a saved scenario, the
 *  chat's working one, or the plant as it stands) with the knobs turned. The
 *  chat's is read against today's jobs as a saved one is. */
export async function buildScenario(i: KnobInput, working: unknown = null, snapshot?: WhatIfInputs): Promise<Built | { error: string }> {
  const inputs = snapshot ?? await getWhatIfInputs();
  let start = defaultScenario(inputs);
  let from: unknown = null;
  let named = "the plant as it stands";
  if (i.saved) {
    const row = await prisma.simScenario.findUnique({ where: { name: scenarioName(i.saved) }, select: { data: true } });
    if (!row) return { error: `No saved scenario is called "${i.saved}" — list_scenarios has their names.` };
    start = loadScenario(inputs, row.data);
    from = row.data;
    named = `the saved scenario "${scenarioName(i.saved)}"`;
  } else if (working !== null) {
    const own = withKnobs(inputs, loadScenario(inputs, working), {});
    if (!own.ok) return { error: `This chat's working scenario cannot be read against today's jobs (${own.error}) — start from the plant (from: plant) or a saved scenario.` };
    start = own.scenario;
    named = "this chat's working scenario";
  }
  const built = withKnobs(inputs, start, knobsOf(i));
  if (!built.ok) return { error: built.error };
  return { inputs, scenario: built.scenario, from, start: named };
}

/** The scenario with its queue optimised, when asked. */
function optimised(b: Built, optimize: boolean | undefined): { scenario: Scenario; optimized: { complete: boolean } | null } {
  if (!optimize) return { scenario: b.scenario, optimized: null };
  const o = optimizeQueueWithin(b.inputs, b.scenario, OPTIMIZE_MS);
  return { scenario: { ...b.scenario, queue: o.queue }, optimized: { complete: o.complete } };
}

const kpiView = (r: WhatIfResult) => {
  const k = kpisOf(r);
  return { ordersOpen: k.active, ordersLate: k.late, ordersOnTime: k.onTime, ordersBlocked: k.blocked, ordersUndated: k.undated, lastClearsISO: k.lastEta };
};

const MAX_JOB_ROWS = 60;
/** Holds and splits listed among a scenario's knobs — what a call takes back. */
const MAX_KNOB_ROWS = 100;

type JobsShown = "late" | "changed" | "all";

/** What a scenario does against today's reality, and its knobs — the answer
 *  of simulate_scenario and keep_scenario. */
function scenarioReport(b: Built, scenario: Scenario, ctx: ToolCtx, o: { show?: JobsShown; optimized: { complete: boolean } | null }) {
  const { inputs } = b;
  const result = simulate(inputs, scenario);
  const baseline = simulate(inputs, defaultScenario(inputs));
  const open = result.jobs.filter((j) => !j.done);
  const show = o.show ?? null;
  const listed = open.filter((j) => (show === "all" ? true : show === "late" ? j.late : show === "changed" ? j.deltaDays !== 0 : j.late || j.deltaDays !== 0));
  const knobs = knobsOfScenario(scenario, inputs);
  return {
    today: ctx.todayISO,
    startedFrom: b.start,
    scenario: describeScenario(scenario, inputs),
    knobs: { ...knobs, holds: knobs.holds.slice(0, MAX_KNOB_ROWS), splits: knobs.splits.slice(0, MAX_KNOB_ROWS) },
    addedManHoursADay: scenarioCost(scenario),
    ...(o.optimized ? { queueOptimised: o.optimized.complete ? "yes" : "partly — the best order found in the time allowed" } : {}),
    reality: kpiView(baseline),
    withScenario: kpiView(result),
    weeklyPlan: inputs.plan
      ? {
          planNo: inputs.plan.planNo, fromISO: inputs.plan.minISO, toISO: inputs.plan.maxISO, workingDays: result.planWorkingDays,
          departments: result.stages.map((s) => ({
            dept: s.dept, requiredH: Math.round(s.required), availableH: s.available === null ? null : Math.round(s.available),
            loadPct: s.load === null ? null : Math.round(s.load * 100),
          })),
        }
      : null,
    jobs: listed.slice(0, MAX_JOB_ROWS).map((j) => ({
      job: j.id, bom: j.bom, qty: j.qty, due: j.dueISO, today: j.baselineISO, scenario: j.etaISO,
      ...(j.deltaDays ? { movesDays: j.deltaDays } : {}), ...(j.late ? { late: true } : {}), ...(j.blockedBy ? { blockedAt: j.blockedBy } : {}),
    })),
    jobsListed: Math.min(listed.length, MAX_JOB_ROWS),
    jobsMatching: listed.length,
    openJobs: open.length,
    queueFront: scenario.queue.slice(0, 15),
  };
}

// ------------------------------------------------------------------ reads

export const listScenariosTool: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "list_scenarios",
  title: "Looking at the saved scenarios",
  description: "The what-if scenarios saved for everyone (name, who saved it and when, what it changes), and the run order the worklists follow now, if one is set.",
  schema: { type: "object", properties: {}, additionalProperties: false },
  tabs: TABS,
  async run() {
    const [rows, live, liveCount, inputs] = await Promise.all([
      prisma.simScenario.findMany({ orderBy: { updatedAt: "desc" }, take: 100, select: { name: true, data: true, savedBy: true, updatedAt: true } }),
      prisma.runOrderEntry.findFirst({ orderBy: { appliedAt: "desc" }, select: { appliedAt: true, appliedBy: true } }),
      prisma.runOrderEntry.count(),
      getWhatIfInputs(),
    ]);
    return {
      ok: true,
      text: JSON.stringify({
        scenarios: rows.map((r) => ({ name: r.name, savedBy: r.savedBy, savedAt: r.updatedAt.toISOString(), changes: describeScenario(loadScenario(inputs, r.data), inputs) })),
        runOrder: live ? { jobs: liveCount, setBy: live.appliedBy, setAt: live.appliedAt.toISOString() } : null,
      }),
    };
  },
};

interface SimulateInput extends StartInput {
  show?: JobsShown;
}

export const simulateScenarioTool: ReadTool<SimulateInput> = {
  kind: "read",
  name: "simulate_scenario",
  title: "Running a what-if scenario",
  description:
    "Run a what-if on the plant's model — it changes nothing, not even this chat's working scenario (keep_scenario keeps one). Start from this chat's working scenario (the default; the plant as it stands when there is none), the plant (from: plant) or a saved scenario, and turn the knobs: workers per department, hours a worker adds, Fridays, stoppages, material holds, split batches, jobs rushed to the front, or the optimised queue. Returns the scenario and its knobs against today's reality: orders late and when the last clears, the weekly plan's load per department, and the jobs that are late or move (each with its due day, today's forecast and the scenario's). A job is one component of one order, \"MO|ITEM\".",
  schema: {
    type: "object",
    properties: {
      ...KNOB_PROPS,
      from: FROM,
      optimize: OPTIMIZE,
      show: { type: "string", enum: ["late", "changed", "all"], description: "Which jobs to list: late = late under the scenario, changed = their date moves, all = every open job (at most 60 rows). Default: late and changed." },
    },
    additionalProperties: false,
  },
  tabs: TABS,
  parse: (r) => parseStartInput(r) as SimulateInput | string,
  status: (i) => (i.optimize ? "Optimising the queue" : "Running the scenario"),
  async run(i, ctx) {
    const built = await buildScenario(i, workingStart(i, ctx));
    if ("error" in built) return { ok: false, text: built.error };
    const { scenario, optimized } = optimised(built, i.optimize);
    return { ok: true, text: JSON.stringify(scenarioReport(built, scenario, ctx, { show: i.show, optimized })) };
  },
};

export const keepScenarioTool: ReadTool<StartInput> = {
  kind: "read",
  name: "keep_scenario",
  title: "Keeping the what-if for this chat",
  description:
    "Make a what-if this chat's working scenario — what the next what-if, comparison or deadline search starts from — and say what it does. Nothing in the plant changes and no card is needed: it is kept on this chat alone. Use it when the person asks for a what-if (\"add two welders\", \"and Fridays too\"), so the next question builds on it; weigh variants without keeping them with simulate_scenario. Built like simulate_scenario: from the working scenario (the default), the plant as it stands (from: plant — start afresh) or a saved scenario, with the knobs turned. A knob given replaces that knob of the start — stoppages, holds and splits as whole lists, so send back the result's knobs with the one change; a knob left out keeps it. Returns what it does against today's reality.",
  schema: { type: "object", properties: { ...KNOB_PROPS, from: FROM, optimize: OPTIMIZE }, additionalProperties: false },
  tabs: TABS,
  // a chat's own — never in an automation, where there is no chat
  // the reads beside it would start from the scenario it replaces
  serial: true,
  parse: parseStartInput,
  status: (i) => (i.optimize ? "Optimising the queue" : "Running the what-if"),
  async run(i, ctx) {
    if (!ctx.working || ctx.conversationId === null) return { ok: false, text: "A working scenario is kept only in a chat the person is in." };
    const built = await buildScenario(i, workingStart(i, ctx));
    if ("error" in built) return { ok: false, text: built.error };
    const { scenario, optimized } = optimised(built, i.optimize);
    // the person's own chat alone; the calls after this one start from it
    const wrong = await keepOnChat(built.inputs, scenario, ctx);
    if (wrong) return { ok: false, text: wrong };
    return {
      ok: true,
      text: JSON.stringify({ kept: "This chat's working scenario now — the next what-if starts from it.", ...scenarioReport(built, scenario, ctx, { optimized }) }),
    };
  },
};

interface DeadlineInput extends StartInput {
  mos?: string[];
  fridays?: boolean;
  keep?: boolean;
}

/** How long the deadline search may take inside one request. */
const DEADLINE_MS = 5000;

/** The cheapest way to meet the deadlines — searched on the what-if model. */
export const planForDeadlinesTool: ReadTool<DeadlineInput> = {
  kind: "read",
  name: "plan_for_deadlines",
  title: "Finding what it takes to meet the deadlines",
  description:
    "What it takes to bring the late orders back on time — or only the orders named — searched on the plant's what-if model: first what costs nothing (the order the jobs are worked in), then one step at a time the addition that rescues the most per man-hour: more workers at a department, or Fridays worked (overtime for today's crew is not in the model). Returns each step with what it does (late orders and days late after it), the man-hours a week it adds, the knobs of the result and the orders still late, if any. It changes nothing in the plant; keep: true keeps the result as this chat's working scenario exactly (its job order too). Starts like simulate_scenario (the chat's working scenario, the plant, or a saved scenario, with knobs turned).",
  schema: {
    type: "object",
    properties: {
      ...KNOB_PROPS,
      from: FROM,
      mos: { type: "array", maxItems: 50, items: { type: "string", minLength: 3, maxLength: 60 }, description: "Only these orders (their MOs) must make their due day; leave out for every order with a due day." },
      fridays: { type: "boolean", description: "May it suggest working Fridays (default yes)." },
      keep: { type: "boolean", description: "true = keep the result as this chat's working scenario, exactly as found (its job order too, which its knobs alone cannot carry) — so the next question, save_scenario or apply_run_order (fromChat) builds on it." },
    },
    additionalProperties: false,
  },
  tabs: TABS,
  // kept, it changes what the reads beside it start from
  serial: true,
  parse: (r) => {
    const base = parseStartInput(r);
    if (typeof base === "string") return base;
    return {
      ...base,
      ...(Array.isArray(r.mos) && r.mos.length ? { mos: [...new Set((r.mos as string[]).map((m) => m.trim()).filter(Boolean))] } : {}),
      ...(r.fridays === false ? { fridays: false } : {}),
      ...(r.keep === true ? { keep: true } : {}),
    };
  },
  status: () => "Searching for what meets the deadlines",
  async run(i, ctx) {
    const built = await buildScenario(i, workingStart(i, ctx));
    if ("error" in built) return { ok: false, text: built.error };
    if (i.mos) {
      const open = new Set(built.inputs.jobs.map((j) => j.mo));
      const unknown = i.mos.filter((m) => !open.has(m));
      if (unknown.length) return { ok: false, text: `Not open in today's queue: ${unknown.join(", ")}.` };
    }
    const p = planForDeadlines(built.inputs, built.scenario, { mos: i.mos, budgetMs: DEADLINE_MS, allowFridays: i.fridays !== false });
    const knobs = knobsOfScenario(p.scenario, built.inputs);
    const keepError = i.keep ? await keepOnChat(built.inputs, p.scenario, ctx) : null;
    return {
      ok: true,
      text: JSON.stringify({
        startedFrom: built.start,
        summary: describePlan(p),
        before: { lateOrders: p.before.late, daysLate: p.before.lateDays, cannotTime: p.before.blocked },
        steps: p.steps.map((s) => ({ change: s.change, addsManHoursAWeek: Math.round(s.costMhWeek), lateOrdersAfter: s.after.late, daysLateAfter: s.after.lateDays })),
        after: { lateOrders: p.after.late, daysLate: p.after.lateDays, stillLate: p.after.orders.filter((o) => o.late).map((o) => ({ mo: o.mo, due: o.dueISO, finishes: o.etaISO })) },
        met: p.met,
        searchComplete: p.complete,
        addsManHoursAWeek: Math.round(p.costMhWeek),
        scenario: describeScenario(p.scenario, built.inputs),
        knobs: { ...knobs, holds: knobs.holds.slice(0, MAX_KNOB_ROWS), splits: knobs.splits.slice(0, MAX_KNOB_ROWS) },
        ...(i.keep ? { kept: keepError ?? "This chat's working scenario now — exactly as found, its job order too." } : {}),
      }),
    };
  },
};

export const SIMULATOR_TOOLS = [listScenariosTool, simulateScenarioTool, keepScenarioTool, planForDeadlinesTool] as const;
