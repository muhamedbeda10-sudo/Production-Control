import { beforeEach, describe, expect, it, vi } from "vitest";

// The app's clock (lib/server/clock.ts): once an hour — the ticks of minute 7
// — it clears what has outlived its keep; any other tick does nothing. The
// chats only when the owner set how long they are kept.

const h = vi.hoisted(() => ({
  prisma: {
    appEvent: { deleteMany: vi.fn() },
    aiInboxItem: { deleteMany: vi.fn() },
    aiFile: { deleteMany: vi.fn() },
    session: { deleteMany: vi.fn() },
    aiFeedback: { deleteMany: vi.fn() },
    aiConversation: { deleteMany: vi.fn(), findMany: vi.fn() },
  },
  settings: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: { ...h.prisma, aiSettings: { findUnique: h.settings }, $transaction: h.transaction } }));

import { runClock } from "@/lib/server/clock";

const deletes = () => Object.values(h.prisma).map((t) => t.deleteMany);
const day = 86_400_000;

beforeEach(() => {
  vi.resetAllMocks();
  for (const d of deletes()) d.mockResolvedValue({ count: 0 });
  h.settings.mockResolvedValue({ chatKeepDays: 0 });
  h.prisma.aiConversation.findMany.mockResolvedValue([]);
  h.transaction.mockImplementation(async (ops: unknown[]) => Promise.all(ops));
});

describe("the app's clock", () => {
  it("does nothing on a tick that is not minute 7", async () => {
    await runClock(new Date("2026-11-21T08:06:00Z"));
    for (const d of deletes()) expect(d).not.toHaveBeenCalled();
  });

  it("clears what outlived its keep at minute 7", async () => {
    const now = new Date("2026-11-21T08:07:00Z");
    await runClock(now);
    expect(h.prisma.appEvent.deleteMany).toHaveBeenCalledWith({ where: { at: { lt: new Date(now.getTime() - 90 * day) } } });
    expect(h.prisma.aiFile.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: new Date(now.getTime() - 14 * day) } } });
    expect(h.prisma.session.deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: now } } });
    expect(h.prisma.aiInboxItem.deleteMany).toHaveBeenCalledTimes(1);
  });

  it("keeps every chat while the owner has not set how long (the default)", async () => {
    await runClock(new Date("2026-11-21T08:07:00Z"));
    expect(h.prisma.aiConversation.findMany).not.toHaveBeenCalled();
    expect(h.prisma.aiConversation.deleteMany).not.toHaveBeenCalled();
    h.settings.mockResolvedValue(null);
    await runClock(new Date("2026-11-21T09:07:00Z"));
    expect(h.prisma.aiConversation.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes the chats unused for the days the owner set, pinned ones kept, with the ratings that quoted them", async () => {
    const now = new Date("2026-11-21T08:07:00Z");
    h.settings.mockResolvedValue({ chatKeepDays: 30 });
    h.prisma.aiConversation.findMany.mockResolvedValue([{ id: 3 }, { id: 9 }]);
    await runClock(now);
    expect(h.prisma.aiConversation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { pinned: false, updatedAt: { lt: new Date(now.getTime() - 30 * day) } }, take: 500,
    }));
    expect(h.prisma.aiFeedback.deleteMany).toHaveBeenCalledWith({ where: { conversationId: { in: [3, 9] } } });
    expect(h.prisma.aiConversation.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [3, 9] }, pinned: false } });
  });

  it("never throws when the housekeeping fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.prisma.appEvent.deleteMany.mockRejectedValue(new Error("down"));
    await expect(runClock(new Date("2026-11-21T08:07:00Z"))).resolves.toBeUndefined();
  });
});
