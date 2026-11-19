import { beforeEach, describe, expect, it, vi } from "vitest";

// Background jobs (lib/server/ai/jobs.ts) and their tools: queued from a
// chat within a person's limit, run on the tick in legs that carry the job's
// conversation, delivered to the inbox when the job says it is done or its
// legs run out, stopped with a word when they fail, cancelled by their owner.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      aiJob: { findMany: fn(), count: fn(), create: fn(), updateMany: fn(), update: fn(), findUnique: fn(), deleteMany: fn() },
      user: { findUnique: fn() },
      aiUsage: { create: fn(), update: fn() },
      aiFile: { findMany: fn() },
      $transaction: fn(),
    },
    status: { ok: true, reason: null as string | null },
    settings: { autoModel: "claude-haiku-5-5", autoEffort: "low", maxCalls: 12, actionsPaused: false },
    ask: fn(),
    toolsFor: fn(),
    deliverToInbox: fn(),
    lines: [] as string[],
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ effectiveUser: (u: unknown) => u, hiddenTabsOf: () => new Set<string>(), hasPerm: () => false }));
vi.mock("@/lib/server/ai/access", () => ({ aiStatusFor: async () => h.status, apiKeyOf: () => "sk", getAiSettings: async () => h.settings }));
vi.mock("@/lib/server/ai/agent", () => ({ ask: h.ask, questionMessages: (q: string, c: string) => [{ role: "user", content: q }, { role: "system", content: c }] }));
vi.mock("@/lib/server/ai/tools", () => ({ toolsFor: h.toolsFor }));
vi.mock("@/lib/server/ai/playbook", () => ({ getPlaybookText: async () => "", plantContext: async () => ({ playbook: "", stores: "" }) }));
vi.mock("@/lib/server/inbox", () => ({ deliverToInbox: h.deliverToInbox }));
vi.mock("@/lib/server/line", () => ({ withLine: (line: string, f: () => unknown) => { h.lines.push(line); return f(); } }));

import type { AiJob, User } from "@prisma/client";
import { cancelJobFor, runDueJobs, startJobFor } from "@/lib/server/ai/jobs";
import { cancelJobTool, listJobsTool, startJobTool } from "@/lib/server/ai/tools/jobs";
import { JOB_DONE_MARK, JOB_LIMITS } from "@/lib/domain/aiJobs";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const user = (o: Partial<User> = {}) => ({ id: 7, name: "Sara", isAdmin: false, active: true, ...o }) as User;
const ctxOf = (o: Partial<ToolCtx> = {}): ToolCtx => ({ user: user(), hidden: new Set(), now: new Date("2026-11-03T08:00:00Z"), todayISO: "2026-11-03", conversationId: 3, automationId: null, line: "LV", ...o });
const job = (o: Partial<AiJob> = {}): AiJob => ({
  id: 5, userId: 7, title: "Late orders", instruction: "Go through them.", line: "TR", conversationId: null, status: "queued", legs: 0, attempts: 1, failures: 0, history: [], fileIds: [], actionIds: [], costUsd: 0,
  error: null, lockedUntil: null, inboxId: null, createdAt: new Date("2026-11-03T07:00:00Z"), startedAt: null, finishedAt: null, ...o,
});
const answer = (text: string, o: Partial<{ error: string; fileId: number }> = {}) => ({
  added: [{ role: "user", content: "q" }, { role: "assistant", content: text }], tokens: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
  calls: 2, queries: 1, changes: 0, stop: "end_turn", text, firstTokenMs: 10, totalMs: 100, ...(o.error ? { error: o.error } : {}),
});

/** A job in the queue: the list reads it slim, the claim then reads the row — running. */
function queue(j: AiJob) {
  h.prisma.aiJob.findMany.mockResolvedValue([{ id: j.id, status: j.status, startedAt: j.startedAt }]);
  h.prisma.aiJob.findUnique.mockResolvedValue({ ...j, status: "running" });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.lines.length = 0;
  h.status = { ok: true, reason: null };
  h.prisma.$transaction.mockImplementation(async (f: (tx: unknown) => unknown) => f(h.prisma));
  h.prisma.aiJob.count.mockResolvedValue(0);
  h.prisma.aiJob.create.mockImplementation(async ({ data }: { data: Partial<AiJob> }) => job({ id: 9, ...data }));
  h.prisma.aiJob.updateMany.mockResolvedValue({ count: 1 });
  h.prisma.aiJob.update.mockImplementation(async ({ where, data }: { where: { id: number }; data: Partial<AiJob> }) => job({ id: where.id, ...data }));
  h.prisma.user.findUnique.mockResolvedValue(user());
  h.prisma.aiUsage.create.mockResolvedValue({ id: 70 });
  h.prisma.aiUsage.update.mockResolvedValue({});
  h.toolsFor.mockReturnValue([{ kind: "read", name: "query_database" }, { kind: "write", name: "set_order_hold", area: "tracker" }]);
  h.deliverToInbox.mockResolvedValue([100]);
});

describe("queuing a job", () => {
  it("keeps the job for the person on the chat's line, within their open-jobs limit", async () => {
    const r = await startJobTool.run({ title: " Late  orders ", instruction: " Go through them. " }, ctxOf());
    expect(r).toMatchObject({ ok: true, text: expect.stringContaining('Queued job #9 "Late orders"') });
    expect(h.prisma.aiJob.create.mock.calls[0][0].data).toEqual({ userId: 7, title: "Late orders", instruction: "Go through them.", line: "LV", conversationId: 3 });
    h.prisma.aiJob.count.mockResolvedValue(JOB_LIMITS.open);
    expect(await startJobTool.run({ title: "x", instruction: "y" }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("queued or running already") });
    expect(await startJobFor(user(), { title: "", instruction: "y" })).toEqual({ ok: false, error: expect.stringContaining("title") });
  });

  it("lists the person's jobs and cancels their own open ones alone", async () => {
    h.prisma.aiJob.findMany.mockResolvedValue([job({ status: "done", legs: 2, finishedAt: new Date("2026-11-03T07:20:00Z"), costUsd: 0.12 })]);
    expect(JSON.parse((await listJobsTool.run({}, ctxOf())).text)).toEqual([{ id: 5, title: "Late orders", status: "done", legs: 2, createdAt: "2026-11-03T07:00:00.000Z", finishedAt: "2026-11-03T07:20:00.000Z", costUsd: 0.12, error: null }]);
    h.prisma.aiJob.findUnique.mockResolvedValue(job({ status: "cancelled" }));
    expect(await cancelJobTool.run({ id: 5 }, ctxOf())).toEqual({ ok: true, text: 'Cancelled job #5 "Late orders".' });
    expect(h.prisma.aiJob.updateMany.mock.calls[0][0].where).toEqual({ id: 5, userId: 7, status: { in: ["queued", "running"] } });
    h.prisma.aiJob.updateMany.mockResolvedValue({ count: 0 });
    expect(await cancelJobFor(7, 6)).toEqual({ ok: false, error: expect.stringContaining("not one of the person's own") });
  });
});

describe("running a job's legs", () => {
  it("runs a leg as the owner on the job's line with its conversation, and keeps it when the job is not done", async () => {
    queue(job({ history: [{ role: "user", content: "earlier" }, { role: "assistant", content: "read 10 of 30" }], legs: 1, status: "running" }));
    h.ask.mockResolvedValue(answer("read 20 of 30 now"));
    expect(await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 })).toEqual({ legs: 1 });
    expect(h.lines).toEqual(["TR"]);
    expect(h.prisma.aiJob.findMany.mock.calls[0][0].select).toEqual({ id: true, status: true, startedAt: true });
    expect(h.prisma.aiJob.updateMany.mock.calls[0][0].data).toMatchObject({ status: "running", attempts: { increment: 1 } });
    const call = h.ask.mock.calls[0][0];
    expect(call.history).toHaveLength(2);
    expect(call.question[0].content).toContain("Carry on");
    expect(call.question[1].content).toContain("leg 2 of at most 6");
    expect(call.ctx).toMatchObject({ jobId: 5, conversationId: null, automationId: null, line: "TR" });
    expect(call).toMatchObject({ via: "automation", allowAuto: false, timeoutMs: JOB_LIMITS.legMaxMs, maxCalls: 12 });
    expect(h.toolsFor).toHaveBeenCalledWith(user(), { hidden: expect.any(Set), actionsPaused: false, unattended: true, chatFiles: false });
    expect(h.prisma.aiUsage.create.mock.calls[0][0].data).toMatchObject({ userId: 7, question: "Job: Late orders" });
    const kept = h.prisma.aiJob.update.mock.calls.at(-1)![0];
    expect(kept.where).toEqual({ id: 5 });
    expect(kept.data).toMatchObject({ legs: 2, lockedUntil: null });
    expect(kept.data.history).toHaveLength(4);
    expect(kept.data.status).toBeUndefined();
    expect(h.deliverToInbox).not.toHaveBeenCalled();
  });

  it("delivers the report to the inbox when the job says it is done, with the files and changes its legs made", async () => {
    queue(job({ fileIds: [41] }));
    h.ask.mockImplementation(async (o: { events: { file: (id: number) => void; action: (v: { id: number }) => void } }) => {
      o.events.file(42);
      o.events.action({ id: 300 });
      return answer(`# Late orders\n\nThree are late.\n\n${JOB_DONE_MARK}`);
    });
    await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 });
    expect(h.ask.mock.calls[0][0].question[0].content).toBe("Go through them.");
    expect(h.deliverToInbox).toHaveBeenCalledWith([{ userId: 7, kind: "suggestion", title: "Late orders", body: "# Late orders\n\nThree are late.", fromName: "Background job", fileIds: [41, 42], actionIds: [300] }]);
    expect(h.prisma.aiJob.update.mock.calls.at(-1)![0].data).toMatchObject({ status: "done", legs: 1, inboxId: 100, fileIds: [41, 42], actionIds: [300] });
  });

  it("reads the sheets attached in the chat it was queued from — named to the leg, the reading tool offered", async () => {
    queue(job({ conversationId: 3 }));
    h.prisma.aiFile.findMany.mockResolvedValue([{ id: 102, name: "MOs.xlsx", kind: "excel", size: 2048 }]);
    h.ask.mockResolvedValue(answer("read 200 of 2001 rows"));
    await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 });
    expect(h.toolsFor).toHaveBeenCalledWith(user(), { hidden: expect.any(Set), actionsPaused: false, unattended: true, chatFiles: true });
    expect(h.prisma.aiFile.findMany.mock.calls[0][0].where).toMatchObject({ userId: 7, conversationId: 3, kind: { in: ["excel", "csv"] } });
    const call = h.ask.mock.calls[0][0];
    // the job's own conversation stays none: what it makes is the job's, only the reading reaches the chat
    expect(call.ctx).toMatchObject({ jobId: 5, conversationId: null, filesChatId: 3 });
    expect(call.question[1].content).toContain('file #102 "MOs.xlsx" (Excel workbook, 2 KB)');
  });

  it("finishes with what it has on the last leg, stops with a word when a leg fails, and keeps nothing of a cancelled leg", async () => {
    queue(job({ legs: JOB_LIMITS.legs - 1, status: "running" }));
    h.ask.mockResolvedValue(answer("Report without the mark"));
    await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 });
    expect(h.ask.mock.calls[0][0].question[0].content).toContain("last leg");
    expect(h.deliverToInbox).toHaveBeenCalledWith([expect.objectContaining({ kind: "report", body: "Report without the mark" })]);
    expect(h.prisma.aiJob.update.mock.calls.at(-1)![0].data).toMatchObject({ status: "done" });

    vi.clearAllMocks();
    queue(job());
    h.prisma.aiJob.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.aiJob.update.mockImplementation(async ({ where, data }: { where: { id: number }; data: Partial<AiJob> }) => job({ id: where.id, ...data }));
    h.prisma.user.findUnique.mockResolvedValue(user());
    h.prisma.aiUsage.create.mockResolvedValue({ id: 71 });
    h.ask.mockResolvedValue(answer("", { error: "Claude API error 529" }));
    await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 });
    // a first failure: tried again at the next tick, nothing sent
    expect(h.prisma.aiJob.update.mock.calls.at(-1)![0].data).toMatchObject({ failures: 1, lockedUntil: null });
    expect(h.deliverToInbox).not.toHaveBeenCalled();
    queue(job({ failures: JOB_LIMITS.failures - 1 }));
    await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 });
    expect(h.prisma.aiJob.update.mock.calls.at(-1)![0].data).toMatchObject({ status: "failed", error: expect.stringContaining("Claude API error 529") });
    expect(h.deliverToInbox).toHaveBeenCalledWith([expect.objectContaining({ kind: "message", title: "Job stopped: Late orders" })]);

    vi.clearAllMocks();
    queue(job());
    h.prisma.aiJob.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.aiJob.findUnique.mockResolvedValueOnce({ ...job(), status: "running" }).mockResolvedValueOnce({ status: "cancelled" });
    h.prisma.user.findUnique.mockResolvedValue(user());
    h.prisma.aiUsage.create.mockResolvedValue({ id: 72 });
    h.ask.mockResolvedValue(answer(`done ${JOB_DONE_MARK}`));
    await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 });
    expect(h.prisma.aiJob.update).not.toHaveBeenCalled();
    expect(h.deliverToInbox).not.toHaveBeenCalled();
  });

  it("waits for the next tick when there is no room for a leg, and stops a job the assistant is closed to", async () => {
    queue(job());
    expect(await runDueJobs({ now: new Date(), deadline: Date.now() + 10_000 })).toEqual({ legs: 0 });
    expect(h.ask).not.toHaveBeenCalled();
    h.status = { ok: false, reason: "userDayCap" };
    await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 });
    expect(h.ask).not.toHaveBeenCalled();
    // today's allowance spent: the job waits, its try not counted
    expect(h.prisma.aiJob.update.mock.calls.at(-1)![0].data).toMatchObject({ lockedUntil: expect.any(Date), attempts: { decrement: 1 } });
    h.status = { ok: false, reason: "off" };
    await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 });
    expect(h.prisma.aiJob.update.mock.calls.at(-1)![0].data).toMatchObject({ status: "failed", error: expect.stringContaining("not available to Sara") });
    // a leg that kept being cut off: stopped after its tries
    queue(job({ attempts: 10 }));
    h.status = { ok: true, reason: null };
    await runDueJobs({ now: new Date(), deadline: Date.now() + 300_000 });
    expect(h.prisma.aiJob.update.mock.calls.at(-1)![0].data).toMatchObject({ status: "failed", error: expect.stringContaining("cut off") });
  });
});
