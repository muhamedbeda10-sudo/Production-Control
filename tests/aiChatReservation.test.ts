import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ lock: vi.fn(), count: vi.fn(), conversation: vi.fn(), update: vi.fn(), usage: vi.fn(), transaction: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { $transaction: h.transaction } }));
import { reserveChatTurn, reserveRead } from "@/lib/server/ai/chatReservation";

beforeEach(() => {
  vi.resetAllMocks();
  h.transaction.mockImplementation((fn) => fn({ $queryRaw: h.lock, aiUsage: { count: h.count, create: h.usage }, aiConversation: { create: h.conversation, update: h.update } }));
  h.count.mockResolvedValue(0);
  h.conversation.mockResolvedValue({ id: 10, title: "Question", model: "model" });
  h.usage.mockResolvedValue({ id: 20 });
});
const input = { userId: 5, question: "Question", model: "model", existing: null, now: new Date("2026-10-24T10:00:00Z"), runningWindowMs: 330_000 };

describe("reserving an AI question", () => {
  it("locks this user before checking and reserving usage in the same transaction", async () => {
    expect(await reserveChatTurn(input)).toMatchObject({ conversation: { id: 10 }, usage: { id: 20 } });
    expect(h.lock.mock.calls[0][1]).toBe(5);
    expect(h.lock.mock.invocationCallOrder[0]).toBeLessThan(h.count.mock.invocationCallOrder[0]);
    expect(h.count.mock.invocationCallOrder[0]).toBeLessThan(h.usage.mock.invocationCallOrder[0]);
  });
  it("does not create another conversation or usage record while one is running", async () => {
    h.count.mockResolvedValue(1);
    expect(await reserveChatTurn(input)).toBeNull();
    expect(h.conversation).not.toHaveBeenCalled();
    expect(h.usage).not.toHaveBeenCalled();
  });
  it("keeps an existing chat on the same model without writing it", async () => {
    await reserveChatTurn({ ...input, existing: { id: 4, title: "Old chat", model: "model" } });
    expect(h.conversation).not.toHaveBeenCalled();
    expect(h.update).not.toHaveBeenCalled();
    expect(h.usage).toHaveBeenCalledWith({ data: expect.objectContaining({ conversationId: 4, model: "model" }) });
  });
  it("moves an existing chat to this question's model in the same transaction, up or down", async () => {
    h.update.mockResolvedValue({ id: 4, title: "Old chat", model: "model" });
    expect(await reserveChatTurn({ ...input, existing: { id: 4, title: "Old chat", model: "old-model" } })).toMatchObject({ conversation: { model: "model" } });
    expect(h.update).toHaveBeenCalledWith({ where: { id: 4 }, data: { model: "model" } });
    expect(h.usage).toHaveBeenCalledWith({ data: expect.objectContaining({ conversationId: 4, model: "model" }) });
  });
});

describe("reserving a file read", () => {
  const read = { userId: 5, model: "model", question: "Read 2 papers", reserveUsd: 0.1234567, now: new Date("2026-10-24T10:00:00Z") };
  it("checks the caps after the lock and writes the read's expected cost on its row at once", async () => {
    const check = vi.fn().mockResolvedValue({ ok: true, reason: null });
    expect(await reserveRead({ ...read, check })).toEqual({ usage: { id: 20 } });
    expect(h.lock.mock.invocationCallOrder[0]).toBeLessThan(check.mock.invocationCallOrder[0]);
    expect(h.count).toHaveBeenCalledWith({ where: expect.objectContaining({ userId: 5, finishedAt: null, conversationId: null }) });
    expect(h.usage).toHaveBeenCalledWith({ data: { userId: 5, model: "model", question: "Read 2 papers", costUsd: 0.123457 } });
  });
  it("lets one read run at a time per person", async () => {
    h.count.mockResolvedValue(1);
    const check = vi.fn();
    expect(await reserveRead({ ...read, check })).toEqual({ busy: true });
    expect(check).not.toHaveBeenCalled();
    expect(h.usage).not.toHaveBeenCalled();
  });
  it("starts nothing once a cap is reached", async () => {
    expect(await reserveRead({ ...read, check: async () => ({ ok: false, reason: "plantCap" as const }) })).toEqual({ deny: "plantCap" });
    expect(h.usage).not.toHaveBeenCalled();
  });
});
