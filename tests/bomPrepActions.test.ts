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
    me: fn(),
    engine: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/tracking", () => ({ engineTracker: h.engine }));
vi.mock("@/lib/server/auth", () => ({
  getCurrentUser: h.me, hasPerm: (u: { perms: string[] }, key: string) => u.perms.includes(key),
  hiddenTabsOf: (u: { hidden?: string[] }) => new Set(u.hidden ?? []),
}));

import { bomPrepHistoryAction, setBomPrepAction } from "@/app/tracker/prepActions";
import { factoryDayISO } from "@/lib/domain/dates";
import { ACCESS_TEXT, forbiddenText } from "@/lib/server/access";

const TODAY = factoryDayISO(new Date());
const row = (over: Record<string, unknown> = {}) => ({ id: 7, state: "drawing", date: new Date(`${TODAY}T00:00:00Z`), note: null, by: "Sara", createdAt: new Date(), ...over });

beforeEach(() => {
  vi.clearAllMocks();
  h.me.mockResolvedValue({ id: 1, name: "Sara", perms: ["tracker.prep"] });
  h.prisma.$queryRaw.mockResolvedValue([{ n: 1 }]);
  // the box lines' orders: a panel order and a meter box order on B-1, a meter box order on B-2
  h.engine.mockResolvedValue({ tr: [], lv: [{ bom: "B-1", family: "" }, { bom: "b-1 ", family: "MB" }, { bom: "B-2", family: "MB" }] });
  h.tx.bomPrepEvent.findFirst.mockResolvedValue(null);
  h.tx.bomPrepEvent.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => row({ ...data, id: 8 }));
});

describe("setBomPrepAction", () => {
  it("asks the line's own key (the matrix's prep.mark)", async () => {
    expect((await setBomPrepAction({ line: "TR", bom: "b-1", state: "drawing", dateISO: TODAY })).ok).toBe(true);
    expect(await setBomPrepAction({ line: "LV", bom: "b-1", state: "drawing", dateISO: TODAY })).toEqual({ ok: false, code: "forbidden", error: forbiddenText("prep.mark") });
    h.me.mockResolvedValue({ id: 1, name: "Sara", perms: ["lv.prep"] });
    expect((await setBomPrepAction({ line: "LV", bom: "b-1", state: "drawing", dateISO: TODAY })).ok).toBe(true);
  });

  it("refuses whoever lacks the key or the line's sheet, and writes nothing", async () => {
    h.me.mockResolvedValue({ id: 1, name: "Sara", perms: [] });
    expect(await setBomPrepAction({ line: "TR", bom: "B-1", state: "drawing", dateISO: TODAY })).toEqual({ ok: false, code: "forbidden", error: forbiddenText("prep.mark") });
    h.me.mockResolvedValue({ id: 1, name: "Sara", perms: ["tracker.prep"], hidden: ["tracker"] });
    expect(await setBomPrepAction({ line: "TR", bom: "B-1", state: "drawing", dateISO: TODAY })).toEqual({ ok: false, code: "forbidden", error: forbiddenText("prep.mark") });
    expect(h.tx.bomPrepEvent.create).not.toHaveBeenCalled();
  });

  it("adds a row under the BOM's key, with who marked it", async () => {
    const r = await setBomPrepAction({ line: "TR", bom: "  b-1 ", state: "nesting", dateISO: TODAY, note: " rev B " });
    expect(r).toMatchObject({ ok: true, data: { state: "nesting", dateISO: TODAY, note: "rev B" } });
    expect(h.tx.bomPrepEvent.create.mock.calls[0][0].data).toMatchObject({ line: "TR", bom: "B-1", state: "nesting", note: "rev B", byId: 1, by: "Sara" });
  });

  it("refuses a BOM the line has no order on", async () => {
    h.prisma.$queryRaw.mockResolvedValue([]);
    const r = await setBomPrepAction({ line: "TR", bom: "B-1", state: "drawing", dateISO: TODAY });
    expect(r.ok).toBe(false);
    expect(h.tx.bomPrepEvent.create).not.toHaveBeenCalled();
  });

  it("keeps the box lines apart though they share a store: each marks its own plan's BOMs only (ADR 0026)", async () => {
    // B-2 is on a meter box order only: the panels' key cannot mark it, the meter boxes' can
    h.me.mockResolvedValue({ id: 1, name: "Sara", perms: ["lv.prep", "mb.prep"] });
    expect((await setBomPrepAction({ line: "LV", bom: "B-2", state: "drawing", dateISO: TODAY })).ok).toBe(false);
    expect(h.tx.bomPrepEvent.create).not.toHaveBeenCalled();
    expect((await setBomPrepAction({ line: "MB", bom: "b-2", state: "drawing", dateISO: TODAY })).ok).toBe(true);
    // stored under the box lines' shared store
    expect(h.tx.bomPrepEvent.create.mock.calls[0][0].data).toMatchObject({ line: "LV", bom: "B-2" });
    // no engine run: no box order to mark
    h.engine.mockResolvedValue(null);
    expect((await setBomPrepAction({ line: "LV", bom: "B-1", state: "drawing", dateISO: TODAY })).ok).toBe(false);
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
    const r = await bomPrepHistoryAction({ line: "LV", bom: "b-1" });
    expect(r).toMatchObject({ ok: true, data: { canMark: false, history: [{ id: 2, state: "nesting" }, { id: 1, state: "drawing" }] } });
    expect(h.prisma.bomPrepEvent.findMany.mock.calls[0][0].where).toEqual({ line: "LV", bom: "B-1" });
  });

  it("reads a line's marks only for whom sees that line's Plan Tracker (audit PERM-2)", async () => {
    h.me.mockResolvedValue({ id: 1, name: "Sara", perms: [], hidden: ["tracker.lv"] });
    expect(await bomPrepHistoryAction({ line: "LV", bom: "B-1" })).toEqual({ ok: false, code: "forbidden", error: forbiddenText("tracker.read") });
    expect(h.prisma.bomPrepEvent.findMany).not.toHaveBeenCalled();
    h.prisma.bomPrepEvent.findMany.mockResolvedValue([]);
    expect(await bomPrepHistoryAction({ line: "TR", bom: "B-1" })).toMatchObject({ ok: true });
  });

  it("asks a signed-in account", async () => {
    h.me.mockResolvedValue(null);
    expect(await bomPrepHistoryAction({ line: "TR", bom: "B-1" })).toEqual({ ok: false, code: "auth", error: ACCESS_TEXT.auth });
  });
});
