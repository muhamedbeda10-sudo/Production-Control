import { beforeEach, describe, expect, it, vi } from "vitest";

// The app's clock (lib/server/clock.ts): once an hour — the ticks of minute 7
// — it clears what has outlived its keep and gives the cockpit's trend its
// point for the day; any other tick does nothing.

const h = vi.hoisted(() => ({
  prisma: {
    appEvent: { deleteMany: vi.fn() },
    aiInboxItem: { deleteMany: vi.fn() },
    aiFile: { deleteMany: vi.fn() },
    session: { deleteMany: vi.fn() },
  },
  cockpit: vi.fn(),
  snapshot: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/kpis", () => ({ getCockpit: h.cockpit, recordKpiSnapshot: h.snapshot }));
vi.mock("@/lib/server/line", () => ({ withLine: (_l: string, f: () => unknown) => f() }));

import { runClock } from "@/lib/server/clock";

beforeEach(() => {
  vi.resetAllMocks();
  for (const t of Object.values(h.prisma)) t.deleteMany.mockResolvedValue({ count: 0 });
  h.cockpit.mockResolvedValue({ kpis: 1 });
  h.snapshot.mockResolvedValue(undefined);
});

describe("the app's clock", () => {
  it("does nothing on a tick that is not minute 7", async () => {
    await runClock(new Date("2026-11-21T08:06:00Z"));
    for (const t of Object.values(h.prisma)) expect(t.deleteMany).not.toHaveBeenCalled();
    expect(h.snapshot).not.toHaveBeenCalled();
  });

  it("clears what outlived its keep, and records the cockpit's point, at minute 7", async () => {
    const now = new Date("2026-11-21T08:07:00Z");
    await runClock(now);
    const day = 86_400_000;
    expect(h.prisma.appEvent.deleteMany).toHaveBeenCalledWith({ where: { at: { lt: new Date(now.getTime() - 90 * day) } } });
    expect(h.prisma.aiFile.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: new Date(now.getTime() - 14 * day) } } });
    expect(h.prisma.session.deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: now } } });
    expect(h.prisma.aiInboxItem.deleteMany).toHaveBeenCalledTimes(1);
    expect(h.snapshot).toHaveBeenCalledWith({ kpis: 1 });
  });

  it("still records the cockpit's point when the housekeeping fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.prisma.appEvent.deleteMany.mockRejectedValue(new Error("down"));
    await runClock(new Date("2026-11-21T08:07:00Z"));
    expect(h.snapshot).toHaveBeenCalled();
  });
});
