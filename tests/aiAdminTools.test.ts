import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's tools for its own settings (Admin → AI): the owner's alone,
// what each card says, that each runs the page's own action with the fields
// the page posts, how it is undone — and that the API key never shows.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      user: { findMany: fn(), findFirst: fn() },
      aiUsage: { groupBy: fn(), aggregate: fn() },
      aiFeedback: { findMany: fn(), findUnique: fn(), count: fn() },
      aiCheck: { findMany: fn(), findUnique: fn(), findFirst: fn(), count: fn() },
      aiPlaybookEntry: { findUnique: fn() },
    },
    access: { getAiSettings: fn(), monthSpend: fn(), daySpend: fn(), todayStart: () => new Date("2026-10-11T22:00:00Z") },
    data: { getSettings: fn() },
    scheduler: { schedulerStatus: fn() },
    actions: {
      setAiEnabled: fn(), setAiModel: fn(), setAiLimits: fn(), setAiPause: fn(), setAutomationHours: fn(), setAiUserAccess: fn(), setAiUserRights: fn(),
      setupAutomationClock: fn(), removeAutomationClock: fn(), saveAiCheck: fn(), setAiCheckActive: fn(), deleteAiCheck: fn(), runAiCheck: fn(),
      setFeedbackDone: fn(), feedbackToRule: fn(), saveAiKey: fn(), removeAiKey: fn(), testAi: fn(), saveAiHeadTools: fn(),
    },
    playbook: { setPlaybookRuleActive: fn() },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/ai/access", () => h.access);
vi.mock("@/lib/server/automations/scheduler", () => h.scheduler);
vi.mock("@/lib/server/data", () => h.data);
vi.mock("@/app/admin/ai/actions", () => h.actions);
vi.mock("@/app/ai/playbook/actions", () => h.playbook);
vi.mock("@/lib/server/ai/playbook", () => ({
  checkPlaybookInput: (i: { topic: string; title: string; body: string }) => (i.body.trim() ? { topic: i.topic, title: i.title.trim(), body: i.body.trim() } : { error: "Write the rule itself." }),
}));

import type { AiSettings, User } from "@prisma/client";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { checkToolInput } from "@/lib/server/ai/input";
import {
  AI_ADMIN_TOOLS, deleteAiCheckTool, feedbackToRuleTool, getAiSettingsTool, retireFeedbackRuleTool, runAiCheckTool, saveAiCheckTool, setAiCheckActiveTool, setAiSettingsTool,
  setAiUserAccessTool, setAutomationClockTool, setFeedbackDoneTool,
} from "@/lib/server/ai/tools/aiAdmin";

const user = (o: Partial<User> = {}) => ({ id: 1, name: "Omar", email: "omar@atc.test", isAdmin: true, isOwner: true, perms: "", active: true, ...o }) as User;
const ctxOf = (u: User): ToolCtx => ({ user: u, hidden: new Set(), now: new Date("2026-10-12T08:00:00Z"), todayISO: "2026-10-12", conversationId: 1, automationId: null });
const owner = ctxOf(user());
const admin = ctxOf(user({ id: 2, name: "Sara", isOwner: false }));
const fdOf = (m: ReturnType<typeof vi.fn>, call = 0) => m.mock.calls[call][0] as FormData;
const parsed = <I,>(tool: Parameters<typeof checkToolInput<I>>[0], raw: unknown): I => {
  const c = checkToolInput<I>(tool, raw);
  if (!c.ok) throw new Error(c.error);
  return c.input;
};
const refused = (tool: Parameters<typeof checkToolInput>[0], raw: unknown) => {
  const c = checkToolInput(tool, raw);
  return c.ok ? null : c.error;
};

const settings = (o: Partial<AiSettings> = {}) =>
  ({
    id: 1, enabled: true, apiKeyEnc: "enc:SECRET-CIPHERTEXT", apiKeyHint: "Wx9Q", model: "claude-opus-5-5", effort: "medium",
    chatModel: "claude-sonnet-5-5", chatEffort: "medium", fileModel: "claude-opus-5-5", autoModel: "claude-opus-5-5", autoEffort: "medium", monthlyUsd: 200, dailyUsd: 20, maxCalls: 14,
    autoFrom: "07:00", autoTo: "19:00", autoWeekdays: [0, 1, 2, 3, 4, 6], reviewAt: "07:30", reviewPaused: false,
    loopPaused: true, planAt: "06:45", checkAt: "12:30", guardAt: "20:30", dbPassword: "db-pass", actionsPaused: false, automationsPaused: false,
    ideasWeekISO: null, tickSecretHash: "hash", lastTickAt: null, updatedBy: "Omar", updatedAt: new Date(), ...o,
  }) as AiSettings;

beforeEach(() => {
  vi.clearAllMocks();
  for (const f of Object.values(h.actions)) f.mockResolvedValue({ ok: true, message: "Saved." });
  h.playbook.setPlaybookRuleActive.mockResolvedValue({ ok: true, id: 12 });
  h.access.getAiSettings.mockResolvedValue(settings());
  h.data.getSettings.mockResolvedValue({ aiHeadTools: null });
  h.access.monthSpend.mockResolvedValue(50);
  h.access.daySpend.mockResolvedValue(4);
  h.scheduler.schedulerStatus.mockResolvedValue({ scheduled: true, outdated: false, lastTickAt: null, lastJobRuns: [], error: null });
});

describe("the AI admin tools", () => {
  it("are the owner's alone, on the users area, with unique names, and none touches the API key", () => {
    const names = AI_ADMIN_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of AI_ADMIN_TOOLS) {
      expect(t.ownerOnly).toBe(true);
      if (t.kind === "write") expect(t.area).toBe("users");
    }
    expect(names.some((n) => /key|test_ai/.test(n))).toBe(false);
  });

  it("refuses everyone but the owner", async () => {
    expect(await getAiSettingsTool.run({}, admin)).toMatchObject({ ok: false });
    expect(await setAiSettingsTool.describe(parsed(setAiSettingsTool, { enabled: false }), admin)).toEqual({ error: expect.stringContaining("Only the owner") });
    expect(await setAiUserAccessTool.describe(parsed(setAiUserAccessTool, { user: "x@atc.test", enabled: true }), admin)).toEqual({ error: expect.stringContaining("Only the owner") });
    expect(await deleteAiCheckTool.describe({ id: 1 }, admin)).toEqual({ error: expect.stringContaining("Only the owner") });
  });
});

describe("get_ai_settings", () => {
  it("reads what the page shows — never the key, its hint or the reader's password", async () => {
    h.prisma.user.findMany.mockResolvedValue([
      { id: 1, name: "Omar", email: "omar@atc.test", isOwner: true, active: true, perms: "ai.suggestions", aiAccess: null },
      { id: 5, name: "Mona", email: "mona@atc.test", isOwner: false, active: true, perms: "ai.act.tracker,orders.edit", aiAccess: { userId: 5, enabled: true, monthlyUsd: 30, dailyUsd: 5 } },
    ]);
    h.prisma.aiUsage.groupBy.mockResolvedValue([{ userId: 5, _sum: { costUsd: 12.345 } }]);
    h.prisma.aiUsage.aggregate.mockResolvedValue({ _sum: { costUsd: 40 }, _count: { _all: 9 } });
    h.prisma.aiFeedback.findMany.mockResolvedValue([{ id: 3, createdAt: new Date("2026-10-10T10:00:00Z"), user: { name: "Mona" }, rating: "down", note: "wrong total", question: "q", answer: "a", status: "new" }]);
    h.prisma.aiFeedback.count.mockResolvedValue(1);
    h.prisma.aiCheck.findMany.mockResolvedValue([{ id: 4, question: "How many tanks?", expect: "12", referenceSql: null, active: true, lastRunAt: null, lastPass: null, lastWhy: null, lastCostUsd: null }]);
    const r = await getAiSettingsTool.run({}, owner);
    expect(r.ok).toBe(true);
    expect(r.text).not.toMatch(/SECRET|Wx9Q|db-pass|hash/);
    const j = JSON.parse(r.text);
    expect(j.apiKey).toContain("set");
    expect(j.settings).toMatchObject({ enabled: true, monthlyCapUsd: 200, dailyCapUsd: 20, automationHours: "Sun, Mon, Tue, Wed, Thu, Sat · 07:00–19:00" });
    expect(j.people[1]).toMatchObject({ name: "Mona", assistant: "on", monthlyUsd: 30, dailyUsd: 5, spentMonth: 12.35, aiRights: ["ai.act.tracker"] });
    expect(j.people[0].aiRights).toContain("ai.suggestions");
    expect(j.quality).toMatchObject({ openThumbsDown: 1, notes: [{ id: 3, dealtWith: false }], checks: [{ id: 4 }] });
  });
});

describe("set_ai_settings", () => {
  it("changes only what is given, through the page's own actions, and is undone by the old values", async () => {
    const input = parsed(setAiSettingsTool, { dailyCapUsd: 25, automationsPaused: true });
    const p = await setAiSettingsTool.describe(input, owner);
    expect(p).toMatchObject({
      changes: [
        { label: "Plant's daily cap", before: "$20", after: "$25" },
        { label: "Automations", before: "on", after: "off" },
      ],
    });
    expect(setAiSettingsTool.risk).toBeTypeOf("function");
    const out = await setAiSettingsTool.execute(input, owner);
    expect(out.ok).toBe(true);
    // the limits form posts all three, the rest as they are
    expect(Object.fromEntries(fdOf(h.actions.setAiLimits))).toEqual({ monthlyUsd: "200", dailyUsd: "25", maxCalls: "14" });
    expect(Object.fromEntries(fdOf(h.actions.setAiPause))).toEqual({ what: "automations", paused: "true" });
    expect(h.actions.setAiModel).not.toHaveBeenCalled();
    expect(h.actions.setAutomationHours).not.toHaveBeenCalled();
    expect(out.undo).toEqual({ tool: "set_ai_settings", input: { dailyCapUsd: 20, automationsPaused: false } });
    expect(refused(setAiSettingsTool, out.undo!.input)).toBeNull();
  });

  it("sets the model of a chat that carries a file on its own, and puts the old one back on undo", async () => {
    const input = parsed(setAiSettingsTool, { fileModel: "claude-sonnet-5-5" });
    expect(await setAiSettingsTool.describe(input, owner)).toMatchObject({ changes: [{ label: "Photos & files' model", before: "Claude Opus 5.5", after: "Claude Sonnet 5.5" }] });
    const out = await setAiSettingsTool.execute(input, owner);
    expect(out.ok).toBe(true);
    expect(h.actions.setAiModel).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(fdOf(h.actions.setAiModel))).toEqual({ for: "files", model: "claude-sonnet-5-5" });
    expect(out.undo).toEqual({ tool: "set_ai_settings", input: { fileModel: "claude-opus-5-5" } });
    expect(refused(setAiSettingsTool, { fileModel: "claude-3-retired" })).not.toBeNull();
  });

  it("closes the assistant to the team — the owner keeps it, so this chat goes on — and opens it again on undo", async () => {
    const input = parsed(setAiSettingsTool, { enabled: false });
    expect(await setAiSettingsTool.describe(input, owner)).toMatchObject({ changes: [{ label: "Open to the people ticked", before: "open", after: "closed (the owner only)" }] });
    const out = await setAiSettingsTool.execute(input, owner);
    expect(fdOf(h.actions.setAiEnabled).get("on")).toBe("false");
    expect(out.undo).toEqual({ tool: "set_ai_settings", input: { enabled: true } });
  });

  it("hides and reorders the head's tiles through the page's action, the whole list each time, and puts the old list back", async () => {
    const input = parsed(setAiSettingsTool, { headTools: ["chats", "new", "reports"] });
    expect(await setAiSettingsTool.describe(input, owner)).toMatchObject({
      changes: [{ label: "Tools on its head", before: expect.stringContaining("Playbook"), after: "Chats, New chat, Saved reports and formats" }],
    });
    const out = await setAiSettingsTool.execute(input, owner);
    expect(fdOf(h.actions.saveAiHeadTools).get("tools")).toBe("chats,new,reports");
    expect(out.undo).toEqual({ tool: "set_ai_settings", input: { headTools: ["new", "chats", "reports", "stores", "playbook", "automations", "memory", "settings"] } });
  });

  it("keeps Chats on the head, and refuses a tile it does not know", async () => {
    expect(await setAiSettingsTool.describe(parsed(setAiSettingsTool, { headTools: ["new", "memory"] }), owner)).toMatchObject({ error: expect.stringContaining("Chats stays") });
    expect(h.actions.saveAiHeadTools).not.toHaveBeenCalled();
    expect(refused(setAiSettingsTool, { headTools: ["chats", "bogus"] })).toBeTruthy();
  });

  it("posts the hours with the times as the page does, and puts the pair back", async () => {
    const input = parsed(setAiSettingsTool, { hoursFrom: null, hoursTo: null, weekdays: [0, 1, 2, 3, 4] });
    const p = await setAiSettingsTool.describe(input, owner);
    expect(p).toMatchObject({ changes: [{ label: "Automation hours", before: "Sun, Mon, Tue, Wed, Thu, Sat · 07:00–19:00", after: "Sun, Mon, Tue, Wed, Thu · all day" }] });
    const out = await setAiSettingsTool.execute(input, owner);
    expect(Object.fromEntries(fdOf(h.actions.setAutomationHours))).toEqual({ allDay: "true", weekdays: "0,1,2,3,4", reviewAt: "07:30", planAt: "06:45", checkAt: "12:30", guardAt: "20:30" });
    expect(out.undo).toEqual({ tool: "set_ai_settings", input: { hoursFrom: "07:00", hoursTo: "19:00", weekdays: [0, 1, 2, 3, 4, 6] } });
  });

  it("refuses a no-op, the page's own rule, half the hours, and a cap already reached", async () => {
    expect(await setAiSettingsTool.describe(parsed(setAiSettingsTool, { enabled: true }), owner)).toEqual({ error: expect.stringContaining("read so already") });
    expect(await setAiSettingsTool.describe(parsed(setAiSettingsTool, { dailyCapUsd: 300 }), owner)).toEqual({ error: expect.stringContaining("daily cap cannot be more") });
    expect(refused(setAiSettingsTool, { hoursFrom: "08:00" })).toContain("together");
    expect(await setAiSettingsTool.describe(parsed(setAiSettingsTool, { monthlyCapUsd: 40 }), owner)).toEqual({ error: expect.stringContaining("this chat included") });
    expect(await setAiSettingsTool.describe(parsed(setAiSettingsTool, { dailyCapUsd: 4 }), owner)).toEqual({ error: expect.stringContaining("spent $4 today") });
    // no cap at all is always fine
    expect(await setAiSettingsTool.describe(parsed(setAiSettingsTool, { monthlyCapUsd: 0, dailyCapUsd: 0 }), owner)).toMatchObject({ changes: expect.any(Array) });
  });

  it("pausing the assistant's changes waits for approval, stands alone and has no undo; it never turns them back on", async () => {
    const input = parsed(setAiSettingsTool, { changesPaused: true });
    expect(typeof setAiSettingsTool.risk === "function" && setAiSettingsTool.risk(input)).toBe("destructive");
    expect(typeof setAiSettingsTool.risk === "function" && setAiSettingsTool.risk({ enabled: false })).toBe("high");
    expect(refused(setAiSettingsTool, { changesPaused: true, enabled: false })).toContain("of its own");
    expect(refused(setAiSettingsTool, { changesPaused: false })).toContain("Admin → AI");
    const p = await setAiSettingsTool.describe(input, owner);
    expect(p).toMatchObject({ title: "Pause the assistant's changes", changes: [{ label: "Changes by the assistant", before: "on", after: "paused" }] });
    const out = await setAiSettingsTool.execute(input, owner);
    expect(Object.fromEntries(fdOf(h.actions.setAiPause))).toEqual({ what: "actions", paused: "true" });
    expect(out.ok).toBe(true);
    expect(out.undo).toBeUndefined();
  });

  it("says where it stopped when the page refuses a later step", async () => {
    h.actions.setAiPause.mockResolvedValue({ ok: false, error: "Unknown switch." });
    const out = await setAiSettingsTool.execute(parsed(setAiSettingsTool, { maxCalls: 20, reviewPaused: true }), owner);
    expect(out).toEqual({ ok: false, error: "Saved. Then the page refused the rest: Unknown switch." });
  });
});

describe("set_ai_user_access", () => {
  const mona = (o: Record<string, unknown> = {}) => ({ id: 5, name: "Mona", email: "mona@atc.test", isOwner: false, perms: "ai.act.tracker,orders.edit", aiAccess: null, ...o });

  it("opens the assistant to a person with allowances and rights, by label, and puts it all back on undo", async () => {
    h.prisma.user.findFirst.mockResolvedValue(mona());
    const input = parsed(setAiUserAccessTool, { user: "MONA@atc.test", enabled: true, monthlyUsd: 30, dailyUsd: 5, grantRights: ["ai.act.data"], revokeRights: ["ai.act.tracker"] });
    const p = await setAiUserAccessTool.describe(input, owner);
    expect(p).toMatchObject({
      title: "Mona: AI assistant",
      changes: [
        { label: "Mona — AI assistant", before: "off", after: "on" },
        { label: "Mona — monthly allowance", before: "no cap", after: "$30" },
        { label: "Mona — daily allowance", before: "no cap", after: "$5" },
        { label: expect.stringMatching(/^Mona — AI — other data/), before: "no", after: "yes" },
        { label: expect.stringMatching(/^Mona — AI — Plan Tracker/), before: "yes", after: "no" },
      ],
      snapshot: { userId: 5, access: { enabled: false, monthlyUsd: 0, dailyUsd: 0 }, rights: ["ai.act.tracker"] },
    });
    const out = await setAiUserAccessTool.execute(input, owner);
    expect(Object.fromEntries(fdOf(h.actions.setAiUserAccess))).toEqual({ userId: "5", enabled: "true", usd: "30", dayUsd: "5" });
    const rights = fdOf(h.actions.setAiUserRights);
    expect(rights.get("userId")).toBe("5");
    expect(rights.getAll("keys")).toEqual(["ai.act.data"]);
    expect(out.undo).toEqual({
      tool: "set_ai_user_access",
      input: { user: "mona@atc.test", enabled: false, monthlyUsd: 0, dailyUsd: 0, grantRights: ["ai.act.tracker"], revokeRights: ["ai.act.data"] },
    });
    expect(refused(setAiUserAccessTool, out.undo!.input)).toBeNull();
  });

  it("changes only the allowance when only that is given", async () => {
    h.prisma.user.findFirst.mockResolvedValue(mona({ aiAccess: { userId: 5, enabled: true, monthlyUsd: 30, dailyUsd: 5 } }));
    const input = parsed(setAiUserAccessTool, { user: "mona@atc.test", dailyUsd: 8 });
    expect(await setAiUserAccessTool.describe(input, owner)).toMatchObject({ changes: [{ label: "Mona — daily allowance", before: "$5", after: "$8" }] });
    const out = await setAiUserAccessTool.execute(input, owner);
    expect(Object.fromEntries(fdOf(h.actions.setAiUserAccess))).toEqual({ userId: "5", enabled: "true", usd: "30", dayUsd: "8" });
    expect(h.actions.setAiUserRights).not.toHaveBeenCalled();
    expect(out.undo?.input).toEqual({ user: "mona@atc.test", enabled: true, monthlyUsd: 30, dailyUsd: 5 });
  });

  it("refuses the owner's access, every owner right but the morning review, a daily over the monthly, and a no-op", async () => {
    h.prisma.user.findFirst.mockResolvedValue({ ...user(), aiAccess: null });
    expect(await setAiUserAccessTool.describe(parsed(setAiUserAccessTool, { user: "omar@atc.test", enabled: false }), owner)).toEqual({ error: expect.stringContaining("always has the assistant") });
    expect(await setAiUserAccessTool.describe(parsed(setAiUserAccessTool, { user: "omar@atc.test", grantRights: ["ai.act.delete"] }), owner)).toEqual({ error: expect.stringContaining("holds") });
    expect(await setAiUserAccessTool.describe(parsed(setAiUserAccessTool, { user: "omar@atc.test", grantRights: ["ai.suggestions"] }), owner)).toMatchObject({ changes: [{ after: "yes" }] });
    h.prisma.user.findFirst.mockResolvedValue(mona());
    expect(await setAiUserAccessTool.describe(parsed(setAiUserAccessTool, { user: "mona@atc.test", monthlyUsd: 10, dailyUsd: 20 }), owner)).toEqual({ error: expect.stringContaining("daily cap") });
    expect(await setAiUserAccessTool.describe(parsed(setAiUserAccessTool, { user: "mona@atc.test", grantRights: ["ai.act.tracker"] }), owner)).toEqual({ error: expect.stringContaining("reads so already") });
    expect(refused(setAiUserAccessTool, { user: "mona@atc.test" })).toContain("Say what changes");
    expect(refused(setAiUserAccessTool, { user: "mona@atc.test", grantRights: ["orders.edit"] })).toBeTruthy();
  });
});

describe("set_automation_clock", () => {
  it("waits for approval, refuses removing what is not there, and runs the page's own set-up", async () => {
    expect(setAutomationClockTool.risk).toBe("destructive");
    h.scheduler.schedulerStatus.mockResolvedValue({ scheduled: false, outdated: false, lastTickAt: null, lastJobRuns: [], error: null });
    expect(await setAutomationClockTool.describe({ on: false }, owner)).toEqual({ error: expect.stringContaining("nothing to remove") });
    expect(await setAutomationClockTool.describe({ on: true }, owner)).toMatchObject({ changes: [{ before: "not set up", after: "set up" }] });
    const out = await setAutomationClockTool.execute({ on: true }, owner);
    expect(h.actions.setupAutomationClock).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ ok: true, message: "Saved." });
    await setAutomationClockTool.execute({ on: false }, owner);
    expect(h.actions.removeAutomationClock).toHaveBeenCalledTimes(1);
  });
});

describe("quality checks", () => {
  const check = (o: Record<string, unknown> = {}) => ({ id: 4, question: "How many tanks are late?", expect: "12", referenceSql: null, active: true, lastRunAt: null, lastPass: null, ...o });

  it("adds a check from a note and is undone by deleting it", async () => {
    h.prisma.aiCheck.count.mockResolvedValue(3);
    h.prisma.aiFeedback.findUnique.mockResolvedValue({ id: 9, status: "new" });
    h.prisma.aiCheck.findFirst.mockResolvedValue({ id: 17 });
    const input = parsed(saveAiCheckTool, { question: " How many tanks are late? ", expect: "12", feedbackId: 9 });
    expect(await saveAiCheckTool.describe(input, owner)).toMatchObject({ changes: [{ label: "New check", after: "How many tanks are late?" }, { label: "Note #9", after: "dealt with" }] });
    const out = await saveAiCheckTool.execute(input, owner);
    expect(Object.fromEntries(fdOf(h.actions.saveAiCheck))).toEqual({ question: "How many tanks are late?", expect: "12", referenceSql: "", feedbackId: "9" });
    expect(out).toMatchObject({ ok: true, message: "Check #17 added.", undo: { tool: "delete_ai_check", input: { id: 17 } } });
  });

  it("refuses a new check past the limit, and a rewrite that changes nothing", async () => {
    h.prisma.aiCheck.count.mockResolvedValue(100);
    expect(await saveAiCheckTool.describe(parsed(saveAiCheckTool, { question: "q", expect: "e" }), owner)).toEqual({ error: expect.stringContaining("at most 100") });
    h.prisma.aiCheck.findUnique.mockResolvedValue(check());
    expect(await saveAiCheckTool.describe(parsed(saveAiCheckTool, { id: 4, question: "How many tanks are late?", expect: "12" }), owner)).toEqual({ error: expect.stringContaining("reads so already") });
  });

  it("keeps a check's reference SQL when a rewrite leaves it out, and clears it only on null", async () => {
    h.prisma.aiCheck.findUnique.mockResolvedValue(check({ referenceSql: "SELECT 12" }));
    await saveAiCheckTool.execute(parsed(saveAiCheckTool, { id: 4, question: "How many tanks are late now?", expect: "12" }), owner);
    expect(fdOf(h.actions.saveAiCheck).get("referenceSql")).toBe("SELECT 12");
    h.actions.saveAiCheck.mockClear();
    await saveAiCheckTool.execute(parsed(saveAiCheckTool, { id: 4, question: "How many tanks are late now?", expect: "12", referenceSql: null }), owner);
    expect(fdOf(h.actions.saveAiCheck).get("referenceSql")).toBe("");
  });

  it("rewrites a check and is undone by its old words", async () => {
    h.prisma.aiCheck.findUnique.mockResolvedValue(check());
    const input = parsed(saveAiCheckTool, { id: 4, question: "How many tanks are late?", expect: "13", referenceSql: "SELECT 13" });
    expect(await saveAiCheckTool.describe(input, owner)).toMatchObject({ changes: [{ before: "12", after: "13" }, { before: "—", after: "SELECT 13" }] });
    const out = await saveAiCheckTool.execute(input, owner);
    expect(fdOf(h.actions.saveAiCheck).get("id")).toBe("4");
    expect(out.undo).toEqual({ tool: "save_ai_check", input: { id: 4, question: "How many tanks are late?", expect: "12", referenceSql: null } });
    expect(refused(saveAiCheckTool, out.undo!.input)).toBeNull();
  });

  it("switches a check off and back, deletes one (waiting for approval) and runs one", async () => {
    h.prisma.aiCheck.findUnique.mockResolvedValue(check());
    expect(await setAiCheckActiveTool.describe({ id: 4, active: true }, owner)).toEqual({ error: expect.stringContaining("on already") });
    const off = await setAiCheckActiveTool.execute({ id: 4, active: false }, owner);
    expect(h.actions.setAiCheckActive).toHaveBeenCalledWith(4, false);
    expect(off.undo).toEqual({ tool: "set_ai_check_active", input: { id: 4, active: true } });

    expect(deleteAiCheckTool.risk).toBe("destructive");
    const del = await deleteAiCheckTool.execute({ id: 4 }, owner);
    expect(h.actions.deleteAiCheck).toHaveBeenCalledWith(4);
    expect(del.undo).toEqual({ tool: "save_ai_check", input: { question: "How many tanks are late?", expect: "12", referenceSql: null } });

    h.actions.runAiCheck.mockResolvedValue({ ok: true, pass: false, why: "It said 11.", costUsd: 0.0421 });
    expect(await runAiCheckTool.describe({ id: 4 }, owner)).toMatchObject({ changes: [{ before: "never run", after: "run now" }] });
    expect(await runAiCheckTool.execute({ id: 4 }, owner)).toEqual({ ok: true, message: "Check #4 failed: It said 11. (cost $0.042)." });
    expect(h.actions.runAiCheck).toHaveBeenCalledWith(4);
  });
});

describe("notes on answers", () => {
  it("marks a note dealt with, undone by opening it again", async () => {
    h.prisma.aiFeedback.findUnique.mockResolvedValue({ id: 9, status: "new", rating: "down", note: "wrong", question: "q" });
    expect(await setFeedbackDoneTool.describe({ id: 9, done: false }, owner)).toEqual({ error: expect.stringContaining("open already") });
    const out = await setFeedbackDoneTool.execute({ id: 9, done: true }, owner);
    expect(h.actions.setFeedbackDone).toHaveBeenCalledWith(9, true);
    expect(out.undo).toEqual({ tool: "set_feedback_done", input: { id: 9, done: false } });
  });

  it("keeps a note as a playbook rule, undone by retiring the rule and opening the note again", async () => {
    h.prisma.aiFeedback.findUnique.mockResolvedValue({ id: 9, status: "new" });
    h.actions.feedbackToRule.mockResolvedValue({ ok: true, message: "Rule #12 is in the playbook." });
    const input = parsed(feedbackToRuleTool, { id: 9, topic: "planning", title: "Late tanks", body: "Count a tank late from its due date." });
    expect(await feedbackToRuleTool.describe(input, owner)).toMatchObject({ changes: [{ label: "Late tanks", before: "—" }, { label: "Note #9", after: "dealt with" }] });
    const out = await feedbackToRuleTool.execute(input, owner);
    expect(Object.fromEntries(fdOf(h.actions.feedbackToRule))).toEqual({ id: "9", topic: "planning", title: "Late tanks", body: "Count a tank late from its due date." });
    expect(out.undo).toEqual({ tool: "retire_feedback_rule", input: { rule: 12, feedback: 9, reopen: true } });

    expect(retireFeedbackRuleTool.internal).toBe(true);
    h.prisma.aiPlaybookEntry.findUnique.mockResolvedValue({ id: 12, title: "Late tanks", body: "…", active: true });
    h.prisma.aiFeedback.findUnique.mockResolvedValue({ id: 9, status: "done" });
    expect(await retireFeedbackRuleTool.describe({ rule: 12, feedback: 9, reopen: true }, owner)).toMatchObject({ changes: [{ after: "retired" }, { label: "Note #9", after: "new" }] });
    await retireFeedbackRuleTool.execute({ rule: 12, feedback: 9, reopen: true }, owner);
    expect(Object.fromEntries(fdOf(h.playbook.setPlaybookRuleActive))).toEqual({ id: "12", active: "false" });
    expect(h.actions.setFeedbackDone).toHaveBeenCalledWith(9, false);
  });
});
