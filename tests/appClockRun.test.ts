import { beforeEach, describe, expect, it, vi } from "vitest";

// The app's clock (lib/server/clock.ts): once an hour — the ticks of minute 7
// — it clears what has outlived its keep; any other tick does nothing.

const h = vi.hoisted(() => ({
  prisma: {
    appEvent: { deleteMany: vi.fn() },
    aiInboxItem: { deleteMany: vi.fn() },
    aiFile: { deleteMany: vi.fn() },
    session: { deleteMany: vi.fn() },
  },
  settings: vi.fn(),
  morningAlerts: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/watchAlerts", () => ({ morningAlerts: h.morningAlerts }));
vi.mock("@/lib/db", () => ({ prisma: { ...h.prisma, appState: { findUnique: h.settings } } }));

import { runClock } from "@/lib/server/clock";

const deletes = () => Object.values(h.prisma).map((t) => t.deleteMany);
const day = 86_400_000;

beforeEach(() => {
  vi.resetAllMocks();
  for (const d of deletes()) d.mockResolvedValue({ count: 0 });
  h.settings.mockResolvedValue(null);
});

describe("the app's clock", () => {
  it("does not send inbox or push alerts at 7am in Riyadh", async () => {
    await runClock(new Date("2026-12-13T04:07:00Z"));
    expect(h.morningAlerts).not.toHaveBeenCalled();
    expect(h.prisma.session.deleteMany).toHaveBeenCalledOnce();
  });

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

  it("never throws when the housekeeping fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.prisma.appEvent.deleteMany.mockRejectedValue(new Error("down"));
    await expect(runClock(new Date("2026-11-21T08:07:00Z"))).resolves.toBeUndefined();
  });
});
