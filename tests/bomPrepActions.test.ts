import { beforeEach, describe, expect, it, vi } from "vitest";

// The Plan Tracker's drawing & nesting actions (app/tracker/prepActions.ts):
// the line's own key marks, a mark lands only on a BOM of the line, and a new
// mark never touches the ones before it — against a stubbed database.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const tx = { $executeRaw: fn(), bomPrepEvent: { findFirst: fn(), create: fn() } };
  return {
    tx,
    prisma: {
      $queryRaw: fn(),
      bomPrepEvent: { findMany: fn() },
      $transaction: vi.fn(async (f: (t: typeof tx) => Promise<unknown>) => f(tx)),
    },
    guard: fn(),
    me: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({
  requirePerm: h.guard, getCurrentUser: h.me, hasPerm: (u: { perms: string[] }, key: string) => u.perms.includes(key),
  hiddenTabsOf: (u: { hidden?: string[] }) => new Set(u.hidden ?? []),
}));

import { bomPrepHistoryAction, setBomPrepAction } from "@/app/tracker/prepActions";
import { factoryDayISO } from "@/lib/domain/dates";

const TODAY = factoryDayISO(new Date());
const row = (over: Record<string, unknown> = {}) => ({ id: 7, state: "drawing", date: new Date(`${TODAY}T00:00:00Z`), note: null, by: "Sara", createdAt: new Date(), ...over });

beforeEach(() => {
  vi.clearAllMocks();
  h.guard.mockResolvedValue({ user: { id: 1, name: "Sara" } });
  h.me.mockResolvedValue({ id: 1, name: "Sara", perms: ["tracker.prep"] });
  h.prisma.$queryRaw.mockResolvedValue([{ n: 1 }]);
  h.tx.bomPrepEvent.findFirst.mockResolvedValue(null);
  h.tx.bomPrepEvent.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row({ ...data, id: 8 }));
});

describe("setBomPrepAction", () => {
  it("asks the line's own key", async () => {
    await setBomPrepAction({ line: "TR", bom: "b-1", state: "drawing", dateISO: TODAY });
    expect(h.guard).toHaveBeenLastCalledWith("tracker.prep");
    await setBomPrepAction({ line: "LV", bom: "b-1", state: "drawing", dateISO: TODAY });
    expect(h.guard).toHaveBeenLastCalledWith("lv.prep");
  });

  it("refuses whoever lacks the key, and writes nothing", async () => {
    h.guard.mockResolvedValue({ error: "No permission." });
    expect(await setBomPrepAction({ line: "TR", bom: "B-1", state: "drawing", dateISO: TODAY })).toEqual({ ok: false, error: "No permission." });
    expect(h.tx.bomPrepEvent.create).not.toHaveBeenCalled();
  });

  it("adds a row under the BOM's key, with who marked it", async () => {
    const r = await setBomPrepAction({ line: "TR", bom: "  b-1 ", state: "nesting", dateISO: TODAY, note: " rev B " });
    expect(r).toMatchObject({ ok: true, mark: { state: "nesting", dateISO: TODAY, note: "rev B" } });
    expect(h.tx.bomPrepEvent.create.mock.calls[0][0].data).toMatchObject({ line: "TR", bom: "B-1", state: "nesting", note: "rev B", byId: 1, by: "Sara" });
  });

  it("refuses a BOM the line has no order on", async () => {
    h.prisma.$queryRaw.mockResolvedValue([]);
    const r = await setBomPrepAction({ line: "LV", bom: "B-1", state: "drawing", dateISO: TODAY });
    expect(r.ok).toBe(false);
    expect(h.tx.bomPrepEvent.create).not.toHaveBeenCalled();
  });

  it("refuses the same mark again, a day after today and a bad state", async () => {
    h.tx.bomPrepEvent.findFirst.mockResolvedValue(row());
    expect(await setBomPrepAction({ line: "TR", bom: "B-1", state: "drawing", dateISO: TODAY })).toMatchObject({ ok: false, error: expect.stringMatching(/already/) });
    expect(await setBomPrepAction({ line: "TR", bom: "B-1", state: "nesting", dateISO: "2999-01-01" })).toMatchObject({ ok: false, error: expect.stringMatching(/after today/) });
    expect(await setBomPrepAction({ line: "TR", bom: "B-1", state: "cut" as never, dateISO: TODAY })).toMatchObject({ ok: false });
    expect(h.tx.bomPrepEvent.create).not.toHaveBeenCalled();
  });
});

describe("bomPrepHistoryAction", () => {
  it("reads the BOM's marks, the newest first, and whether this account may mark", async () => {
    h.prisma.bomPrepEvent.findMany.mockResolvedValue([row({ id: 2, state: "nesting" }), row({ id: 1 })]);
    const r = await bomPrepHistoryAction("LV", "b-1");
    expect(r).toMatchObject({ ok: true, canMark: false, history: [{ id: 2, state: "nesting" }, { id: 1, state: "drawing" }] });
    expect(h.prisma.bomPrepEvent.findMany.mock.calls[0][0].where).toEqual({ line: "LV", bom: "B-1" });
  });

  it("reads a line's marks only for whom sees that line's Plan Tracker (audit PERM-2)", async () => {
    h.me.mockResolvedValue({ id: 1, name: "Sara", perms: [], hidden: ["tracker.lv"] });
    expect(await bomPrepHistoryAction("LV", "B-1")).toEqual({ ok: false, error: "This line's Plan Tracker is not opened for this account." });
    expect(h.prisma.bomPrepEvent.findMany).not.toHaveBeenCalled();
    h.prisma.bomPrepEvent.findMany.mockResolvedValue([]);
    expect(await bomPrepHistoryAction("TR", "B-1")).toMatchObject({ ok: true });
  });

  it("asks a signed-in account", async () => {
    h.me.mockResolvedValue(null);
    expect(await bomPrepHistoryAction("TR", "B-1")).toEqual({ ok: false, error: "Sign in again." });
  });
});
