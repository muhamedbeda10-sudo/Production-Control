import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's what-if tools (there is no Simulator screen): a what-if
// run against today's jobs, a chat's working scenario kept on the chat,
// saving and deleting scenarios, and the run order — what each card says,
// which of the app's own actions runs, and how each is undone.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      simScenario: { findUnique: fn(), findMany: fn() },
      aiConversation: { updateMany: fn(), findFirst: fn() },
      runOrderEntry: { findMany: fn(), findFirst: fn(), count: fn() },
    },
    perms: new Set<string>(),
    getWhatIfInputs: fn(),
    actions: { saveScenario: fn(), deleteScenario: fn(), applyRunOrder: fn(), clearRunOrder: fn() },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ hasPerm: (_u: unknown, k: string) => h.perms.has(k) }));
vi.mock("@/lib/server/whatif", () => ({ getWhatIfInputs: h.getWhatIfInputs }));
vi.mock("@/app/simulate/actions", () => h.actions);

import { Prisma, type User } from "@prisma/client";
import type { WhatIfInputs, WhatIfJob } from "@/lib/domain/whatif";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { keptForm, planForDeadlinesTool, keepScenarioTool, simulateScenarioTool } from "@/lib/server/ai/tools/simulator";
import { defaultScenario } from "@/lib/domain/whatif";
import { compareScenariosTool, stressTestPlanTool, simulationReadinessTool } from "@/lib/server/ai/tools/simulationReview";
import { checkToolInput, toolsFor } from "@/lib/server/ai/tools";

const job = (id: string, o: Partial<WhatIfJob> = {}): WhatIfJob => ({
  id, mo: id.split("|")[0], bom: "B1", item: id.split("|")[1], dueISO: "2026-10-14",
  left: { cut: 10, weld: 10, finish: 10 }, perPc: { cut: 1, weld: 1, finish: 1 }, baselineDays: 2, blockedBy: null, ...o,
});
const inputs: WhatIfInputs = {
  todayISO: "2026-10-12", holidayISOs: [], rates: { cut: 10, weld: 10, finish: 10 }, rateSigma: { cut: 0, weld: 0, finish: 0 }, rateWindowDays: 20,
  capacity: { Cut: 100, Welding: 100, ShotBlast: 50, Painting: 50 }, jobs: [job("A|TN"), job("B|CF", { dueISO: "2026-10-30" })], plan: null,
};
const user = (o: Partial<User> = {}) => ({ id: 1, name: "Sara", isAdmin: false, ...o }) as User;
const ctxOf = (u: User): ToolCtx => ({ user: u, hidden: new Set(), now: new Date(), todayISO: "2026-10-12", conversationId: 1 });
const ctx = ctxOf(user());
/** A chat whose working scenario is this one (null: none kept yet). */
const working = (scenario: unknown): ToolCtx => ({ ...ctx, working: { scenario } });

beforeEach(() => {
  vi.clearAllMocks();
  h.perms.clear();
  h.getWhatIfInputs.mockResolvedValue(inputs);
  h.prisma.simScenario.findUnique.mockResolvedValue(null);
  h.prisma.runOrderEntry.findMany.mockResolvedValue([]);
  for (const f of Object.values(h.actions)) f.mockResolvedValue({ ok: true });
  h.prisma.aiConversation.updateMany.mockResolvedValue({ count: 1 });
});

describe("simulate_scenario", () => {
  it("runs the knobs against today's reality and lists the jobs that move", async () => {
    const r = await simulateScenarioTool.run({ first: ["B"] }, ctx);
    const j = JSON.parse(r.text);
    expect(j.scenario).toBe("queue edited");
    expect(j.queueFront).toEqual(["B|CF", "A|TN"]);
    expect(j.reality).toMatchObject({ ordersOpen: 2 });
    // A's tank waits behind B's frame now, and misses its day
    expect(j.jobs).toContainEqual(expect.objectContaining({ job: "A|TN", due: "2026-10-14", late: true }));
  });

  it("starts from a saved scenario by its exact name, or says there is none", async () => {
    expect(await simulateScenarioTool.run({ saved: "Nope" }, ctx)).toEqual({ ok: false, text: expect.stringContaining("No saved scenario is called \"Nope\"") });
    h.prisma.simScenario.findUnique.mockResolvedValue({ data: { workFridays: true } });
    expect(JSON.parse((await simulateScenarioTool.run({ saved: "Fridays" }, ctx)).text).scenario).toBe("Fridays on");
  });

  it("will not both rush jobs and optimise the queue", () => {
    expect(checkToolInput(simulateScenarioTool, { first: ["A"], optimize: true })).toEqual({ ok: false, error: expect.stringContaining("not both") });
  });

  it("starts from the chat's working scenario, and leaves it as it is", async () => {
    const c = working({ workFridays: true, queue: ["A|TN", "B|CF"] });
    const j = JSON.parse((await simulateScenarioTool.run({ workersDelta: { Welding: 1 } }, c)).text);
    expect(j).toMatchObject({ startedFrom: "this chat's working scenario", scenario: "+1 Welding · Fridays on", knobs: { workersDelta: { Welding: 1 }, workFridays: true } });
    expect(c.working?.scenario).toEqual({ workFridays: true, queue: ["A|TN", "B|CF"] });
    expect(h.prisma.aiConversation.updateMany).not.toHaveBeenCalled();
    expect(JSON.parse((await simulateScenarioTool.run({ from: "plant" }, c)).text)).toMatchObject({ startedFrom: "the plant as it stands", scenario: "reality as-is" });
  });
});

describe("keep_scenario", () => {
  it("turns the knobs on the working scenario, keeps the result on the person's own chat, and the next call builds on it", async () => {
    const c = working({ workFridays: true, queue: ["A|TN", "B|CF"] });
    const r = await keepScenarioTool.run({ workersDelta: { Welding: 2 } }, c);
    expect(r.ok).toBe(true);
    expect(JSON.parse(r.text)).toMatchObject({ kept: expect.stringContaining("working scenario now"), startedFrom: "this chat's working scenario", scenario: "+2 Welding · Fridays on", reality: { ordersOpen: 2 } });
    expect(h.prisma.aiConversation.updateMany).toHaveBeenCalledWith({ where: { id: 1, userId: 1 }, data: { scenario: expect.objectContaining({ workFridays: true, workersDelta: expect.objectContaining({ Welding: 2 }), queue: [] }) } });
    expect(c.working?.scenario).toMatchObject({ workersDelta: expect.objectContaining({ Welding: 2 }) });
    expect(JSON.parse((await keepScenarioTool.run({ shiftHours: 9 }, c)).text).scenario).toBe("+2 Welding · 9h shifts · Fridays on");
  });

  it("starts from the plant when the chat has none, afresh on request, from a saved scenario, and optimises on request", async () => {
    const c = working(null);
    expect(JSON.parse((await keepScenarioTool.run({ workFridays: true }, c)).text)).toMatchObject({ startedFrom: "the plant as it stands", scenario: "Fridays on" });
    expect(JSON.parse((await keepScenarioTool.run({ first: ["B"] }, c)).text).scenario).toBe("Fridays on · queue edited");
    expect(JSON.parse((await keepScenarioTool.run({ from: "plant" }, c)).text).scenario).toBe("reality as-is");
    h.prisma.simScenario.findUnique.mockResolvedValue({ data: { shiftHours: 9 } });
    expect(JSON.parse((await keepScenarioTool.run({ saved: "Short shifts" }, c)).text).scenario).toBe("9h shifts");
    const late = { ...inputs, jobs: [job("A|TN", { dueISO: "2026-10-30" }), job("B|CF", { dueISO: "2026-10-13" })] };
    h.getWhatIfInputs.mockResolvedValue(late);
    expect(JSON.parse((await keepScenarioTool.run({ from: "plant", optimize: true }, c)).text)).toMatchObject({ scenario: "queue edited", queueOptimised: "yes", queueFront: ["B|CF", "A|TN"] });
    expect(checkToolInput(keepScenarioTool, { saved: "Short shifts", from: "plant" })).toEqual({ ok: false, error: expect.stringContaining("not both") });
  });

  it("says when the kept scenario cannot be read, needs a chat the person is in, and one that is still theirs", async () => {
    expect(await keepScenarioTool.run({}, working({ holds: { "A|TN": "someday" } }))).toEqual({ ok: false, text: expect.stringContaining("cannot be read") });
    expect(await keepScenarioTool.run({}, ctx)).toEqual({ ok: false, text: expect.stringContaining("only in a chat") });
    h.prisma.aiConversation.updateMany.mockResolvedValue({ count: 0 });
    expect(await keepScenarioTool.run({}, working(null))).toEqual({ ok: false, text: expect.stringContaining("not there any more") });
  });

  it("is offered in a chat, never to whom the what-ifs are closed", () => {
    expect(toolsFor({ hidden: new Set() }).map((t) => t.name)).toContain("keep_scenario");
    expect(toolsFor({ hidden: new Set(["simulate"]) }).map((t) => t.name)).not.toContain("keep_scenario");
  });
});

describe("what a chat keeps", () => {
  it("keeps the job order only when it was changed, and nothing for the plant as it stands", () => {
    const d = defaultScenario(inputs);
    expect(keptForm(inputs, d)).toBeNull();
    expect(keptForm(inputs, { ...d, workFridays: true })).toMatchObject({ workFridays: true, queue: [] });
    expect(keptForm(inputs, { ...d, queue: [...d.queue].reverse() })).toMatchObject({ queue: [...d.queue].reverse() });
  });
  it("so an order that joins tomorrow takes its place by its due day, and \"start again\" keeps nothing", async () => {
    const c = working(null);
    await keepScenarioTool.run({ workFridays: true }, c);
    expect(h.prisma.aiConversation.updateMany.mock.calls[0][0].data.scenario).toMatchObject({ workFridays: true, queue: [] });
    // the plant hands its jobs over in due-day order
    h.getWhatIfInputs.mockResolvedValue({ ...inputs, jobs: [job("C|TN", { dueISO: "2026-10-13" }), ...inputs.jobs] });
    const j = JSON.parse((await simulateScenarioTool.run({}, c)).text);
    expect(j.queueFront[0]).toBe("C|TN");
    expect(j.scenario).toBe("Fridays on");
    await keepScenarioTool.run({ from: "plant" }, c);
    expect(h.prisma.aiConversation.updateMany.mock.calls[1][0].data.scenario).toBe(Prisma.DbNull);
    expect(c.working?.scenario).toBeNull();
  });
  it("refuses a scenario too large to keep, and keeps a reasonable one", async () => {
    // only what names the plant's own jobs is kept, so it takes a huge plant to get there
    const id = (i: number) => `${String(i).padStart(6, "0")}|${"X".repeat(110)}`;
    const jobs = Array.from({ length: 1800 }, (_, i) => job(id(i)));
    h.getWhatIfInputs.mockResolvedValue({ ...inputs, jobs });
    const huge = {
      queue: jobs.map((j) => j.id).reverse(),
    };
    expect(await keepScenarioTool.run({}, working(huge))).toEqual({ ok: false, text: expect.stringContaining("too large") });
    expect(h.prisma.aiConversation.updateMany).not.toHaveBeenCalled();
    h.getWhatIfInputs.mockResolvedValue(inputs);
    expect((await keepScenarioTool.run({ holds: [{ job: "A|TN", untilISO: "2026-10-20" }] }, working(null))).ok).toBe(true);
  });
  it("plan_for_deadlines keeps its result exactly — its job order too — when asked, and runs alone", async () => {
    const late = { ...inputs, jobs: [job("A|TN", { dueISO: "2026-10-30" }), job("B|CF", { dueISO: "2026-10-13" })] };
    h.getWhatIfInputs.mockResolvedValue(late);
    const c = working(null);
    const j = JSON.parse((await planForDeadlinesTool.run({ keep: true }, c)).text);
    expect(j.kept).toContain("exactly as found");
    expect(h.prisma.aiConversation.updateMany).toHaveBeenCalledTimes(1);
    expect(planForDeadlinesTool.serial).toBe(true);
    expect(keepScenarioTool.serial).toBe(true);
    expect(simulateScenarioTool.serial).toBeUndefined();
    await planForDeadlinesTool.run({}, working(null));
    expect(h.prisma.aiConversation.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe("who is offered the what-ifs", () => {
  it("reads the what-ifs, changes none, and offers nothing when they are closed to the person", () => {
    const names = toolsFor({ hidden: new Set() }).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["list_scenarios", "simulate_scenario", "plan_for_deadlines"]));
    for (const n of ["save_scenario", "delete_scenario", "apply_run_order", "clear_run_order", "restore_scenario", "restore_run_order"]) expect(names).not.toContain(n);
    const hidden = toolsFor({ hidden: new Set(["simulate"]) }).map((t) => t.name);
    expect(hidden.filter((n) => /scenario|run_order/.test(n))).toEqual([]);
  });
});

describe("single-snapshot planning reviews", () => {
  it("loads live inputs once for all alternatives, from the chat's working scenario, and leaves it untouched", async () => {
    const c = working({ workFridays: true });
    const before = structuredClone(c.working);
    const r = await compareScenariosTool.run({ variants: [{ label: "As shown" }, { label: "Crew", workersDelta: { Welding: 1 } }] }, c);
    expect(r.ok).toBe(true);
    expect(h.getWhatIfInputs).toHaveBeenCalledTimes(1);
    const data = JSON.parse(r.text);
    expect(data.scope).toMatchObject({ line: "TR", startedFrom: "this chat's working scenario" });
    expect(data.variants).toHaveLength(2);
    expect(data.alternatives[1].knobs).toMatchObject({ workFridays: true, workersDelta: { Welding: 1 } });
    expect(c.working).toEqual(before);
    expect(h.prisma.aiConversation.updateMany).not.toHaveBeenCalled();
    expect(h.actions.saveScenario).not.toHaveBeenCalled();
    expect(h.actions.applyRunOrder).not.toHaveBeenCalled();
  });
  it("checks access and refuses to pretend transformer forecasts describe panels", async () => {
    for (const tool of [compareScenariosTool, stressTestPlanTool, simulationReadinessTool]) {
      const input = { from: "plant" as const, variants: [{ label: "One" }], stresses: [{ label: "Absence", workersDelta: { Welding: -1 } }] };
      expect((await tool.run(input, { ...ctx, hidden: new Set(["simulate"]) })).ok).toBe(false);
      expect((await tool.run(input, { ...ctx, line: "LV" })).ok).toBe(false);
    }
    expect(h.getWhatIfInputs).not.toHaveBeenCalled();
    expect((await simulationReadinessTool.run({ line: "TR" }, { ...ctx, line: "LV" })).ok).toBe(true);
  });
  it("validates bounded batches, labels, worker reductions and conflicting knobs", () => {
    for (const input of [ { variants: [] }, { variants: Array.from({ length: 5 }, (_, i) => ({ label: String(i) })) }, { variants: [{ label: "Same" }, { label: "same" }] }, { variants: [{ label: "Plant baseline" }] }, { variants: [{ label: "Bad", first: ["A"], optimize: true }] }, { from: "plant", saved: "One", variants: [{ label: "One" }] } ]) expect(checkToolInput(compareScenariosTool, input).ok).toBe(false);
    for (const input of [ { stresses: [] }, { stresses: [{ label: "Empty" }] }, { stresses: [{ label: "Adds workers", workersDelta: { Welding: 1 } }] }, { stresses: [{ label: "No change", workersDelta: { Welding: 0 } }] } ]) expect(checkToolInput(stressTestPlanTool, input).ok).toBe(false);
  });
  it("runs independent stress cases from a common saved start with no writes", async () => {
    h.prisma.simScenario.findUnique.mockResolvedValue({ data: { workFridays: true } });
    const r = await stressTestPlanTool.run({ saved: "Friday", stresses: [{ label: "Absent", workersDelta: { Welding: -1 } }, { label: "Station down", downtimes: [{ stage: "cut", fromISO: "2026-10-12", toISO: "2026-10-13" }] }] }, ctx);
    expect(r.ok).toBe(true);
    expect(h.getWhatIfInputs).toHaveBeenCalledTimes(1);
    const data = JSON.parse(r.text);
    expect(data.rows).toHaveLength(2);
    expect(data.rows[1].label).toBe("Selected scenario");
    expect(data.rows[1].trials).toHaveLength(2);
    expect(h.actions.saveScenario).not.toHaveBeenCalled();
    expect(h.actions.applyRunOrder).not.toHaveBeenCalled();
  });
  it("reports missing coverage explicitly and returns saved-source navigation", async () => {
    const r = await simulationReadinessTool.run({}, ctx);
    expect(JSON.parse(r.text)).toMatchObject({ coverage: null, issues: expect.arrayContaining([expect.objectContaining({ code: "unknown-coverage" })]) });
    // no screen to send the person to: the links are the orders' own
    expect(r.links?.some((l) => l.href === "/simulate")).toBe(false);
  });
});
