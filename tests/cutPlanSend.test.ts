import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Sending a plan's actual cuts to Planning (lib/server/cutPlan.ts sendActuals):
// the plan is claimed (closed) in one step before the send, so of two people
// pressing Send only one sends; a send that fails opens it again.

const h = vi.hoisted(() => ({
  prisma: {
    cutPlan: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    handoverEntry: { groupBy: vi.fn() },
  },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: vi.fn(), lockOrders: vi.fn() }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: vi.fn() }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: vi.fn(), getSettings: vi.fn() }));

import { sendActuals } from "@/lib/server/cutPlan";

const PLAN = { id: 1, plannerPath: "90_Plans/a.xlsx", active: true, firstDay: new Date("2026-12-03T00:00:00Z"), importedAt: new Date("2026-12-02T10:00:00Z"), actualsSentBy: null };
const ROWS = { accepted: true, rows: [{ model: "B", so: "", mo: "MO-1", assy: "CF", planned_units: 5, cut_units: 0, status: "open", cut_source: "", editable: true }] };
let posts = 0;
let postFails = false;

beforeEach(() => {
  vi.clearAllMocks();
  posts = 0;
  postFails = false;
  h.prisma.cutPlan.findUnique.mockResolvedValue(PLAN);
  h.prisma.handoverEntry.groupBy.mockResolvedValue([{ mo: "MO-1", item: "CF", _sum: { qty: 3 } }]);
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts++;
      if (postFails) return new Response(JSON.stringify({ error: "busy" }), { status: 500 });
      return new Response(JSON.stringify({ updated: 1, open_units: { CF: 2 } }));
    }
    return new Response(JSON.stringify(ROWS));
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("sendActuals", () => {
  it("claims the plan, then sends the Daily log's units", async () => {
    h.prisma.cutPlan.updateMany.mockResolvedValue({ count: 1 });
    const r = await sendActuals(1, "Beda");
    expect(r).toEqual({ updated: 1, open: { CF: 2 } });
    expect(h.prisma.cutPlan.updateMany).toHaveBeenCalledWith({ where: { id: 1, active: true }, data: expect.objectContaining({ active: false, actualsSentBy: "Beda" }) });
    expect(posts).toBe(1);
  });

  it("a plan someone else closed meanwhile is not sent again", async () => {
    h.prisma.cutPlan.updateMany.mockResolvedValue({ count: 0 });
    h.prisma.cutPlan.findUnique.mockResolvedValueOnce(PLAN).mockResolvedValueOnce({ actualsSentBy: "Ali" });
    await expect(sendActuals(1, "Beda")).rejects.toThrow(/closed already — Ali sent its cuts/);
    expect(posts).toBe(0);
  });

  it("a send Planning refuses opens the plan again", async () => {
    h.prisma.cutPlan.updateMany.mockResolvedValue({ count: 1 });
    postFails = true;
    await expect(sendActuals(1, "Beda")).rejects.toThrow(/Planning answered: busy/);
    expect(h.prisma.cutPlan.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { active: true, actualsSentAt: null, actualsSentBy: null } });
  });
});
