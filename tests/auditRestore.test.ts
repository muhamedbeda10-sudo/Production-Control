import { describe, it, expect, vi, beforeEach } from "vitest";

// Putting a deleted row back from the history (lib/server/auditRestore.ts): the Closing page's rows go back as they
// were; a row of the old app's retired tables (the Daily log's records, the Orders Registry's orders) never does
// (DATA-13) — nothing reads them as the source any more.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  const tx = {
    auditLog: { findMany: fn() },
    closeoutEntry: { findUnique: fn(), create: fn() },
    closeoutNote: { findUnique: fn(), create: fn() },
    handoverEntry: { findUnique: fn(), create: fn() },
    masterOrder: { findFirst: fn(), create: fn() },
  };
  return {
    tx,
    prisma: {
      auditLog: { findUnique: fn() },
      closeoutEntry: { findUnique: fn(), findMany: fn() },
      closeoutNote: { findMany: fn() },
      handoverEntry: { findMany: fn() },
      masterOrder: { findMany: fn() },
      $transaction: vi.fn(async (f: (t: typeof tx) => Promise<unknown>) => f(tx)),
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ requireAdmin: async () => ({ user: { id: 1 } }), requirePerm: async () => ({ user: { id: 1 } }) }));
vi.mock("@/lib/server/auditActor", () => ({ runAsRestore: (f: () => Promise<unknown>) => f() }));

import { restoreDeleted, stillGone } from "@/lib/server/auditRestore";

const at = new Date("2026-11-12T08:30:00.000Z");
const logLine = (table: string, before: Record<string, unknown>) => ({ id: 9, at, table, rowId: String(before.id), action: "delete", before });

beforeEach(() => {
  vi.clearAllMocks();
  h.tx.auditLog.findMany.mockResolvedValue([]);
  h.tx.closeoutEntry.findUnique.mockResolvedValue(null);
  h.tx.handoverEntry.findUnique.mockResolvedValue(null);
  h.prisma.closeoutEntry.findUnique.mockResolvedValue(null);
});

describe("restoreDeleted", () => {
  it("puts a Closing row back as it was", async () => {
    h.prisma.auditLog.findUnique.mockResolvedValue(logLine("CloseoutEntry", { id: 4, line: "TR", mo: "MO-1", qty: 2, status: "Open", ledgerId: null }));
    expect(await restoreDeleted(9)).toEqual({ ok: true, what: expect.stringContaining("put back") });
    expect(h.tx.closeoutEntry.create).toHaveBeenCalledWith({ data: expect.objectContaining({ id: 4, line: "TR", status: "Open" }) });
  });

  it("puts nothing back into the retired tables — a Daily log record or a registry order", async () => {
    for (const [table, before] of [["HandoverEntry", { id: 7, dept: "Welding", bom: "B1", item: "TN", qty: 3, source: "manual" }], ["MasterOrder", { id: 3, mo: "MO-9" }]] as const) {
      h.prisma.auditLog.findUnique.mockResolvedValue(logLine(table, before));
      const r = await restoreDeleted(9);
      expect(r.ok, table).toBe(false);
      expect(!r.ok && r.error, table).toMatch(/retired/);
    }
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
    expect(h.tx.masterOrder.create).not.toHaveBeenCalled();
  });
});

describe("stillGone", () => {
  it("asks only the live tables; a retired table's deleted row is never offered", async () => {
    h.prisma.closeoutEntry.findMany.mockResolvedValue([{ id: 4 }]);
    const gone = await stillGone([{ table: "CloseoutEntry", rowId: "4" }, { table: "CloseoutEntry", rowId: "5" }, { table: "HandoverEntry", rowId: "7" }, { table: "MasterOrder", rowId: "3" }]);
    expect([...gone]).toEqual(["CloseoutEntry|5"]);
    expect(h.prisma.handoverEntry.findMany).not.toHaveBeenCalled();
    expect(h.prisma.masterOrder.findMany).not.toHaveBeenCalled();
  });
});
