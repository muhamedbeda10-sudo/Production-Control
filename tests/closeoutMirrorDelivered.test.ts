import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- a transformer's closing is its delivery ---------------------------------
// Since 24 Nov 2026 a transformer component's row on the Close-out log is born
// of its delivery (Floor → Delivered), not of its painting or the core's shot
// blast — and a delivery logs only what of its order × component the log does
// not already hold, so a piece painted before and delivered after is never
// logged twice. An LV painting still writes its row.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { mirrorLedgerToCloseoutLog } from "@/lib/server/closeoutMirror";

/** A transaction that knows one order, its Delivered total, and the rows already on the log. */
function fakeTx(o: { delivered: number; roots?: { id: number; qty: number; status: string }[]; kept?: { id: number; qty: number; status: string }[]; line?: string }) {
  const created: Record<string, unknown>[] = [];
  const tx = {
    masterOrder: { findUnique: vi.fn(async () => ({ soi: "SOI-1", bom: "14002E13M13", line: o.line ?? "TR", product: "Panel", fgCode: "LV-FG-1" })) },
    handoverEntry: {
      aggregate: vi.fn(async () => ({ _sum: { qty: o.delivered } })),
      findMany: vi.fn(async () => (o.roots ?? []).map((r, i) => ({ id: 100 + i }))),
    },
    closeoutEntry: {
      findMany: vi.fn(async (a: { where: Record<string, unknown> }) => {
        if ("soi" in a.where) return [];
        if ("orderMo" in a.where) return o.kept ?? [];
        if ("ledgerId" in a.where) return o.roots ?? [];
        return []; // split descendants
      }),
      create: vi.fn(async (a: { data: Record<string, unknown> }) => { created.push(a.data); return a.data; }),
    },
  };
  return { tx: tx as never, created };
}

const ledger = (dept: string, item: string, qty: number) => ({ id: 9, date: new Date("2026-11-24T00:00:00Z"), dept, bom: "14002E13M13", mo: "PF01/MO/1", item, qty });

describe("mirrorLedgerToCloseoutLog — transformers close at Delivered", () => {
  beforeEach(() => vi.clearAllMocks());

  it("writes no row for a transformer's painting or the core's shot blast", async () => {
    for (const [dept, item] of [["Painting", "TN"], ["Painting", "TC"], ["ShotBlast", "CF"]]) {
      const { tx, created } = fakeTx({ delivered: 0 });
      await mirrorLedgerToCloseoutLog(tx, ledger(dept, item, 5), "Floor");
      expect(created).toEqual([]);
    }
  });

  it("writes the delivery's row, the core's too, with the source 'delivered'", async () => {
    for (const item of ["TN", "CF"]) {
      const { tx, created } = fakeTx({ delivered: 4 });
      await mirrorLedgerToCloseoutLog(tx, ledger("Delivered", item, 4), "Floor");
      expect(created).toEqual([expect.objectContaining({ line: "TR", qty: 4, source: "delivered", ledgerId: 9, closeoutMo: "", status: "MO to be close" })]);
    }
  });

  it("logs nothing of pieces its painting already put on the log, only what is beyond", async () => {
    const painted = [{ id: 1, qty: 10, status: "MO to be close" }];
    let t = fakeTx({ delivered: 4, roots: painted });
    await mirrorLedgerToCloseoutLog(t.tx, ledger("Delivered", "TN", 4), null);
    expect(t.created).toEqual([]);

    t = fakeTx({ delivered: 12, roots: painted });
    await mirrorLedgerToCloseoutLog(t.tx, ledger("Delivered", "TN", 5), null);
    expect(t.created).toEqual([expect.objectContaining({ qty: 2 })]);
  });

  it("does not count a cancelled row as on the log, and counts a Done row kept after its closing was deleted", async () => {
    let t = fakeTx({ delivered: 3, roots: [{ id: 1, qty: 3, status: "Cancelled" }] });
    await mirrorLedgerToCloseoutLog(t.tx, ledger("Delivered", "TN", 3), null);
    expect(t.created).toEqual([expect.objectContaining({ qty: 3 })]);

    t = fakeTx({ delivered: 3, kept: [{ id: 2, qty: 3, status: "Done" }] });
    await mirrorLedgerToCloseoutLog(t.tx, ledger("Delivered", "TN", 3), null);
    expect(t.created).toEqual([]);
  });

  it("keeps an LV painting writing its row, and an LV delivery writing none", async () => {
    let t = fakeTx({ delivered: 0, line: "LV" });
    await mirrorLedgerToCloseoutLog(t.tx, ledger("Painting", "PNL", 2), null);
    expect(t.created).toEqual([expect.objectContaining({ line: "LV", qty: 2, source: "painting" })]);

    t = fakeTx({ delivered: 2, line: "LV" });
    await mirrorLedgerToCloseoutLog(t.tx, ledger("Delivered", "PNL", 2), null);
    expect(t.created).toEqual([]);
  });
});
