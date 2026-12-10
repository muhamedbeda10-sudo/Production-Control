import { describe, it, expect, vi, beforeEach } from "vitest";

// Reading the audit log for a screen's History: which rows are asked for, and
// what an account that may not read an order's customer is shown.

const h = vi.hoisted(() => ({ prisma: { auditLog: { findMany: vi.fn(), findFirst: vi.fn() }, closeoutEntry: { findMany: vi.fn() }, handoverEntry: { findMany: vi.fn() }, masterOrder: { findUnique: vi.fn() } } }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));

import { auditSince, auditTablesClosedTo, orderHistory, rowHistory } from "@/lib/server/audit";

const at = new Date("2026-11-12T08:30:00.000Z");
const stored = (over: Record<string, unknown>) => ({
  id: 1, at, table: "MasterOrder", rowId: "14", action: "update", actorId: 7, actorName: "Mona", via: null, subject: "MO-1",
  changed: ["customer", "planQty"], before: { mo: "MO-1", customer: "SEC", planQty: 10 }, after: { mo: "MO-1", customer: "NG", planQty: 12 }, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.auditLog.findMany.mockResolvedValue([]);
  h.prisma.closeoutEntry.findMany.mockResolvedValue([]);
  h.prisma.handoverEntry.findMany.mockResolvedValue([]);
  h.prisma.masterOrder.findUnique.mockResolvedValue(null);
});

const ALL = { customers: true, closeout: true };
const FLOOR = { customers: false, closeout: false };

// the recorded rows (H4) of the order: its papers' rows and its plan order's uploads and edits
const RECORDED = [{ table: "TrackRow", subject: "MO-1" }, { table: "TrackRow", subject: { startsWith: "Plan ", endsWith: " MO-1" } }];

describe("orderHistory", () => {
  it("reads the order's own row, its records and its returns by the MO, the newest first", async () => {
    await orderHistory(" MO-1 ", ALL);
    expect(h.prisma.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { subject: "MO-1", table: { in: ["MasterOrder", "HandoverEntry", "ReturnEntry"] } },
      orderBy: [{ at: "desc" }, { id: "desc" }],
    }));
  });

  it("follows the order's own row by its id, so its changes from before an MO rename stay in its history", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue({ id: 14 });
    const renamed = stored({ id: 3, subject: "MO-OLD", changed: ["mo"], before: { mo: "MO-OLD" }, after: { mo: "MO-1" } });
    h.prisma.auditLog.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([renamed]);
    const rows = await orderHistory("MO-1", ALL);
    expect(h.prisma.auditLog.findMany.mock.calls[1][0].where).toEqual({ OR: [{ table: "MasterOrder", rowId: "14" }, ...RECORDED] });
    expect(rows.map((r) => r.id)).toEqual([3]);
  });

  it("asks nothing for no MO", async () => {
    expect(await orderHistory("  ", ALL)).toEqual([]);
    expect(h.prisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it("hands a row over as the screens read it", async () => {
    h.prisma.auditLog.findMany.mockResolvedValueOnce([stored({})]);
    expect(await orderHistory("MO-1", ALL)).toEqual([expect.objectContaining({
      atISO: "2026-11-12T08:30:00.000Z", actorName: "Mona", changed: ["customer", "planQty"], after: { mo: "MO-1", customer: "NG", planQty: 12 },
    })]);
  });

  it("follows each record through its whole life — one first written on the BOM, or moved away, is all there", async () => {
    const put = stored({ id: 5, table: "HandoverEntry", rowId: "9", changed: ["mo"], before: { mo: null }, after: { mo: "MO-1" } });
    const born = stored({ id: 2, table: "HandoverEntry", rowId: "9", action: "insert", subject: "B-1", changed: [], before: null, after: { mo: null }, at: new Date("2026-11-11T08:00:00.000Z") });
    h.prisma.auditLog.findMany.mockResolvedValueOnce([put]).mockResolvedValueOnce([put, born]);
    const rows = await orderHistory("MO-1", FLOOR);
    expect(rows.map((r) => r.id)).toEqual([5, 2]);
    expect(h.prisma.auditLog.findMany.mock.calls[1][0].where).toEqual({ OR: [{ table: "HandoverEntry", rowId: { in: ["9"] } }, ...RECORDED] });
  });

  it("adds the Closing page's rows of the order's records only for an account that sees the Closing page", async () => {
    const rec = stored({ id: 5, table: "HandoverEntry", rowId: "9", action: "insert", changed: [], before: null, after: {} });
    h.prisma.auditLog.findMany.mockResolvedValue([rec]);
    h.prisma.handoverEntry.findMany.mockResolvedValue([{ id: 12 }]);
    h.prisma.closeoutEntry.findMany.mockResolvedValue([{ id: 40 }]);
    await orderHistory("MO-1", ALL);
    expect(h.prisma.closeoutEntry.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [{ orderMo: "MO-1" }, { ledgerId: { in: [9, 12] } }] } }));
    expect(h.prisma.auditLog.findMany.mock.calls[1][0].where.OR).toContainEqual({ table: "CloseoutEntry", rowId: { in: ["40"] } });
    vi.clearAllMocks();
    h.prisma.auditLog.findMany.mockResolvedValue([rec]);
    await orderHistory("MO-1", FLOOR);
    expect(h.prisma.closeoutEntry.findMany).not.toHaveBeenCalled();
  });

  it("leaves the customer out for an account that may not read it — and a change of nothing else is not listed", async () => {
    h.prisma.auditLog.findMany.mockResolvedValueOnce([stored({}), stored({ id: 2, changed: ["customer"] })]);
    const rows = await orderHistory("MO-1", FLOOR);
    expect(rows.map((r) => r.id)).toEqual([1]);
    expect(rows[0].changed).toEqual(["planQty"]);
    expect(JSON.stringify(rows)).not.toContain("SEC");
    expect(JSON.stringify(rows)).not.toContain("NG");
  });
});

describe("rowHistory", () => {
  it("serves the floor's tables only, by a numeric id", async () => {
    await rowHistory("HandoverEntry", "9", ALL);
    expect(h.prisma.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { table: "HandoverEntry", rowId: "9" } }));
    h.prisma.auditLog.findMany.mockClear();
    // the accounts', the roles' and the settings' history is not a screen's to ask
    for (const table of ["User", "Role", "Settings", "Session", ""]) expect(await rowHistory(table, "1", ALL)).toEqual([]);
    expect(await rowHistory("HandoverEntry", "9 OR 1=1", ALL)).toEqual([]);
    // a close-out log row's, only with the Close-out log
    expect(await rowHistory("CloseoutEntry", "4", FLOOR)).toEqual([]);
    expect(h.prisma.auditLog.findMany).not.toHaveBeenCalled();
  });
});

describe("auditSince", () => {
  it("says when the log began, or nothing while it is empty", async () => {
    h.prisma.auditLog.findFirst.mockResolvedValueOnce({ at });
    expect(await auditSince()).toBe("2026-11-12T08:30:00.000Z");
    h.prisma.auditLog.findFirst.mockResolvedValueOnce(null);
    expect(await auditSince()).toBeNull();
  });
});

describe("auditTablesClosedTo", () => {
  it("closes the accounts' tables to all but the owner, and the Closing page's to whoever does not see it", () => {
    expect(auditTablesClosedTo(true, { closeout: true })).toEqual([]);
    expect(auditTablesClosedTo(false, { closeout: true })).toEqual(["User", "Role", "AiSettings", "AiAccess"]);
    expect(auditTablesClosedTo(true, { closeout: false })).toEqual(["CloseoutEntry", "CloseoutNote"]);
    expect(auditTablesClosedTo(false, { closeout: false })).toEqual(["User", "Role", "AiSettings", "AiAccess", "CloseoutEntry", "CloseoutNote"]);
  });
});
