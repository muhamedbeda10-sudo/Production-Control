import { beforeEach, describe, expect, it, vi } from "vitest";

// The daily planning loop (lib/server/automations/dailyLoop.ts): the owner's
// morning plan, midday check and nightly data guard — when each runs, once a
// day on working days, as the owner with every change waiting, into their
// inbox; the guard silent when nothing looks wrong.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      user: { findFirst: fn() },
      userPref: { findUnique: fn(), updateMany: fn(), create: fn() },
      aiUsage: { create: fn(), update: fn(), findFirst: fn() },
      aiInboxItem: { findFirst: fn() },
      holiday: { findMany: fn() },
    },
    perms: new Set<string>(),
    status: { ok: true },
    settings: { autoModel: "claude-haiku-5-5", autoEffort: "low", maxCalls: 12, actionsPaused: false, loopPaused: false, planAt: "06:45", checkAt: "12:30", guardAt: "20:30" },
    ask: fn(),
    toolsFor: fn(),
    deliverToInbox: fn(),
    findings: fn(),
    lines: [] as string[],
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ effectiveUser: (u: unknown) => u, hasPerm: (_u: unknown, k: string) => h.perms.has(k), hiddenTabsOf: () => new Set<string>() }));
vi.mock("@/lib/server/ai/access", () => ({ aiStatusFor: async () => h.status, apiKeyOf: () => "sk", getAiSettings: async () => h.settings }));
vi.mock("@/lib/server/ai/agent", () => ({ ask: h.ask, questionMessages: (q: string, c: string) => [{ role: "user", content: q }, { role: "system", content: c }] }));
vi.mock("@/lib/server/ai/tools", () => ({ toolsFor: h.toolsFor }));
vi.mock("@/lib/server/ai/playbook", () => ({ getPlaybookText: async () => "", plantContext: async () => ({ playbook: "", stores: "" }) }));
vi.mock("@/lib/server/inbox", () => ({ deliverToInbox: h.deliverToInbox }));
vi.mock("@/lib/server/dataGuard", () => ({ dataGuardFindings: h.findings }));
vi.mock("@/lib/server/line", () => ({
  ownLine: (u: { line?: string }) => u.line ?? "TR",
  withLine: async (line: string, fn: () => Promise<unknown>) => { h.lines.push(line); return fn(); },
}));

import { runDailyLoop } from "@/lib/server/automations/dailyLoop";

const owner = { id: 1, name: "Mohamed", active: true, isOwner: true, isAdmin: true, perms: "", line: "LV" };
// Tuesday 2026-11-03, Cairo (UTC+2 in November)
const cairo = (hhmm: string) => new Date(`2026-11-03T${hhmm}:00+02:00`);
const answer = { added: [], tokens: { inputTokens: 900, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 }, calls: 3, queries: 2, changes: 0, stop: "end_turn", text: "The plan." };
const soon = () => Date.now() + 60_000;

beforeEach(() => {
  vi.clearAllMocks();
  h.lines.length = 0;
  h.perms.clear();
  h.status.ok = true;
  h.settings.loopPaused = false;
  h.prisma.holiday.findMany.mockResolvedValue([]);
  h.prisma.user.findFirst.mockResolvedValue(owner);
  h.prisma.userPref.findUnique.mockResolvedValue(null);
  h.prisma.userPref.updateMany.mockResolvedValue({ count: 0 });
  h.prisma.userPref.create.mockResolvedValue({});
  h.prisma.aiUsage.create.mockResolvedValue({ id: 5 });
  h.prisma.aiUsage.findFirst.mockResolvedValue({ question: "late orders?" });
  h.prisma.aiInboxItem.findFirst.mockResolvedValue(null);
  h.findings.mockResolvedValue([]);
  h.toolsFor.mockReturnValue([{ kind: "write", area: "tracker" }]);
  h.ask.mockResolvedValue(answer);
});

describe("the daily planning loop", () => {
  it("writes the morning plan from its hour, as the owner on their line, every change waiting, into their inbox", async () => {
    expect(await runDailyLoop({ now: cairo("06:50"), deadline: soon() })).toBe(1);
    const call = h.ask.mock.calls[0][0];
    expect(call).toMatchObject({ allowAuto: false, via: "automation", ctx: { user: owner, conversationId: null, todayISO: "2026-11-03" } });
    expect(h.findings).not.toHaveBeenCalled();
    expect(call.question[0].content).toContain("Today's plan for the floor");
    expect(call.question[0].content).toContain("Write it in English");
    expect(call.question[1].content).toContain("This is the day's plan of the daily planning loop for Mohamed, the plant's owner, running by itself");
    expect(call.question[1].content).toContain("Every one waits for their approval — none runs by itself.");
    expect(h.toolsFor.mock.calls[0][1]).toMatchObject({ unattended: true, files: false });
    expect(h.lines).toEqual(["LV"]);
    expect(h.deliverToInbox).toHaveBeenCalledWith([expect.objectContaining({ userId: 1, kind: "report", title: "Today's plan — 2026-11-03", body: "The plan.", fromName: "The daily planning loop", actionIds: [] })]);
    expect(h.prisma.userPref.create).toHaveBeenCalledWith({ data: { userId: 1, key: "ai:loop:planOn", value: "2026-11-03" } });
    expect(h.prisma.aiUsage.update.mock.calls[0][0].data).toMatchObject({ calls: 3, costUsd: expect.any(Number) });
  });

  it("not before its hour, not when paused, not on a Friday, not twice a day, not without an owner", async () => {
    expect(await runDailyLoop({ now: cairo("06:40"), deadline: soon() })).toBe(0);
    h.settings.loopPaused = true;
    expect(await runDailyLoop({ now: cairo("06:50"), deadline: soon() })).toBe(0);
    h.settings.loopPaused = false;
    expect(await runDailyLoop({ now: new Date("2026-11-06T06:50:00+02:00"), deadline: soon() })).toBe(0);
    h.prisma.userPref.findUnique.mockResolvedValue({ value: "2026-11-03" });
    expect(await runDailyLoop({ now: cairo("06:50"), deadline: soon() })).toBe(0);
    h.prisma.userPref.findUnique.mockResolvedValue(null);
    h.prisma.user.findFirst.mockResolvedValue(null);
    expect(await runDailyLoop({ now: cairo("06:50"), deadline: soon() })).toBe(0);
    expect(h.ask).not.toHaveBeenCalled();
  });

  it("a late tick runs what it missed, each marked its own day; the guard says nothing when nothing looks wrong", async () => {
    expect(await runDailyLoop({ now: cairo("21:00"), deadline: soon() })).toBe(2);
    expect(h.ask).toHaveBeenCalledTimes(2);
    expect(h.prisma.userPref.create.mock.calls.map((c) => c[0].data.key)).toEqual(["ai:loop:planOn", "ai:loop:checkOn", "ai:loop:guardOn"]);
    expect(h.deliverToInbox).toHaveBeenCalledTimes(2);
  });

  it("the midday check judges against the morning's plan from the inbox, in the owner's Arabic, with the corrections prepared", async () => {
    h.prisma.aiInboxItem.findFirst.mockResolvedValue({ body: "Welding: 6 tanks." });
    h.prisma.aiUsage.findFirst.mockResolvedValue({ question: "إيه اللي اتأخر؟" });
    h.ask.mockImplementation(async (o: { events: { action: (v: { id: number }) => void } }) => { o.events.action({ id: 88 }); return answer; });
    h.prisma.userPref.findUnique.mockImplementation(async ({ where }: { where: { userId_key: { key: string } } }) => (where.userId_key.key === "ai:loop:planOn" ? { value: "2026-11-03" } : null));
    expect(await runDailyLoop({ now: cairo("12:35"), deadline: soon() })).toBe(1);
    expect(h.prisma.aiInboxItem.findFirst.mock.calls[0][0].where).toMatchObject({ userId: 1, title: "Today's plan — 2026-11-03", fromName: "The daily planning loop", fromUserId: null });
    const q = h.ask.mock.calls[0][0].question[0].content;
    expect(q).toContain("Midday check against this morning's plan");
    expect(q).toContain("Welding: 6 tanks.");
    expect(q).toContain("Egyptian Arabic");
    expect(h.deliverToInbox).toHaveBeenCalledWith([expect.objectContaining({ kind: "suggestion", title: "Midday check — 2026-11-03", actionIds: [88] })]);
  });

  it("the nightly guard hands the assistant what looks wrong, and a failed answer sends nothing", async () => {
    h.findings.mockResolvedValue([{ kind: "openStop", text: "L2 (Cut) has a stop open since 2026-11-01 (2 days)", ref: { stopId: 1 } }]);
    h.prisma.userPref.findUnique.mockImplementation(async ({ where }: { where: { userId_key: { key: string } } }) => (where.userId_key.key === "ai:loop:guardOn" ? null : { value: "2026-11-03" }));
    expect(await runDailyLoop({ now: cairo("20:35"), deadline: soon() })).toBe(1);
    const q = h.ask.mock.calls[0][0].question[0].content;
    expect(q).toContain("The nightly data guard found this");
    expect(q).toContain("## Machine stops still open from an earlier day (1)");
    expect(q).toContain("L2 (Cut) has a stop open");
    expect(h.deliverToInbox).toHaveBeenCalledWith([expect.objectContaining({ title: "Tonight's data guard — 2026-11-03" })]);

    vi.clearAllMocks();
    h.prisma.userPref.findUnique.mockImplementation(async ({ where }: { where: { userId_key: { key: string } } }) => (where.userId_key.key === "ai:loop:guardOn" ? null : { value: "2026-11-03" }));
    h.prisma.userPref.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.aiUsage.create.mockResolvedValue({ id: 6 });
    h.findings.mockResolvedValue([{ kind: "openStop", text: "x", ref: {} }]);
    h.ask.mockResolvedValue({ ...answer, error: "overloaded" });
    expect(await runDailyLoop({ now: cairo("20:35"), deadline: soon() })).toBe(0);
    expect(h.deliverToInbox).not.toHaveBeenCalled();
    expect(h.prisma.aiUsage.update.mock.calls[0][0].data).toMatchObject({ error: "overloaded" });
    // the answer failed, not the run: the day stays claimed and is not asked again
    expect(h.prisma.userPref.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ data: { value: "" } }));
  });

  it("stays quiet when the assistant is not available to the owner, and gives the day back when a run breaks", async () => {
    h.status.ok = false;
    expect(await runDailyLoop({ now: cairo("06:50"), deadline: soon() })).toBe(0);
    expect(h.ask).not.toHaveBeenCalled();
    expect(h.deliverToInbox).not.toHaveBeenCalled();
    expect(h.prisma.userPref.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ data: { value: "" } }));

    h.status.ok = true;
    h.ask.mockRejectedValue(new Error("the database went away"));
    expect(await runDailyLoop({ now: cairo("06:50"), deadline: soon() })).toBe(0);
    expect(h.prisma.userPref.updateMany).toHaveBeenLastCalledWith({ where: { userId: 1, key: "ai:loop:planOn", value: "2026-11-03" }, data: { value: "" } });
  });
});
