import { describe, it, expect, vi, beforeEach } from "vitest";

const FOLLOWED = { stuck: 0, closedMos: [] };
const h = vi.hoisted(() => ({ syncMirroredCloseoutLog: vi.fn(), closedOnCloseoutOf: vi.fn(), readLvUnit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/closeoutMirror", async (actual) => ({
  syncMirroredCloseoutLog: h.syncMirroredCloseoutLog,
  closedOnCloseoutOf: h.closedOnCloseoutOf,
  // the family walk is the real one, over the fake transaction
  splitDescendants: (await actual<typeof import("@/lib/server/closeoutMirror")>()).splitDescendants,
}));
vi.mock("@/lib/server/lvUnit", () => ({ readLvUnit: h.readLvUnit }));

import { settleLvBoxRows, takeBackRecorded } from "@/lib/server/takeBack";

type Row = { id: number; date: Date; dept: string; mo: string; item: string; qty: number; note: string | null; source: string };
const day = (d: string) => new Date(`${d}T00:00:00Z`);

function fakeTx(rows: Row[], closeout: Record<number, { closeoutMo: string; status: string; notes: number }> = {}) {
  const updates: { id: number; qty: number; note: string }[] = [];
  const deletes: number[] = [];
  const tx = {
    handoverEntry: {
      findMany: vi.fn(async () => [...rows].sort((a, b) => b.date.getTime() - a.date.getTime() || b.id - a.id)),
      update: vi.fn(async ({ where, data }: { where: { id: number }; data: { qty: number; note: string } }) => { updates.push({ id: where.id, ...data }); }),
      delete: vi.fn(async ({ where }: { where: { id: number } }) => { deletes.push(where.id); }),
    },
    closeoutEntry: {
      findUnique: vi.fn(async ({ where }: { where: { ledgerId: number } }) => {
        const o = closeout[where.ledgerId];
        return o ? { closeoutMo: o.closeoutMo, status: o.status, _count: { notes: o.notes } } : null;
      }),
    },
  };
  return { tx, updates, deletes };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.syncMirroredCloseoutLog.mockResolvedValue(FOLLOWED);
  h.closedOnCloseoutOf.mockResolvedValue(FOLLOWED);
});

const row = (id: number, d: string, qty: number, o: Partial<Row> = {}): Row => ({ id, date: day(d), dept: "Painting", mo: "MO-1", item: "TC", qty, note: null, source: "worklist", ...o });

describe("takeBackRecorded — a correction on a closing", () => {
  it("lowers the newest records first, removing a row brought to nothing, and its Close-out row follows", async () => {
    const { tx, updates, deletes } = fakeTx([row(1, "2026-11-01", 4), row(2, "2026-11-05", 2)]);
    // the mirror's status as the app writes it
    const { MIRROR_STATUS } = await import("@/lib/domain/closeoutMirror");
    tx.closeoutEntry.findUnique.mockImplementation(async () => ({ closeoutMo: "", status: MIRROR_STATUS, _count: { notes: 0 } }));
    await takeBackRecorded(tx as never, { dept: "Painting", mo: "MO-1", item: "TC", qty: 3, by: "Ali" });
    expect(deletes).toEqual([2]);
    expect(updates).toEqual([{ id: 1, qty: 3, note: "1 taken back on the worklist by Ali" }]);
    expect(h.closedOnCloseoutOf).toHaveBeenCalledWith(tx, 2, 2);
    expect(h.syncMirroredCloseoutLog).toHaveBeenCalledWith(tx, 2, "delete");
    expect(h.syncMirroredCloseoutLog).toHaveBeenCalledWith(tx, 1, { qty: 3, was: 4, item: "TC" });
  });

  it("takes pieces back off a row the office already worked, as long as the ERP has not closed them", async () => {
    const { tx, updates, deletes } = fakeTx([row(1, "2026-11-01", 4)], { 1: { closeoutMo: "SF01/MO/9", status: "MO to be close", notes: 1 } });
    await takeBackRecorded(tx as never, { dept: "Painting", mo: "MO-1", item: "TC", qty: 1, by: null });
    expect(h.syncMirroredCloseoutLog).toHaveBeenCalledWith(tx, 1, { qty: 3, was: 4, item: "TC" });
    expect(updates).toEqual([{ id: 1, qty: 3, note: "1 taken back on the worklist" }]);
    expect(deletes).toEqual([]);
  });

  it("refuses when the pieces are already closed on the ERP", async () => {
    h.syncMirroredCloseoutLog.mockResolvedValue({ stuck: 1, closedMos: ["SF01/MO/9"] });
    h.closedOnCloseoutOf.mockResolvedValue({ stuck: 4, closedMos: ["SF01/MO/9"] });
    const lower = fakeTx([row(1, "2026-11-01", 4)]);
    await expect(takeBackRecorded(lower.tx as never, { dept: "Painting", mo: "MO-1", item: "TC", qty: 1, by: null })).rejects.toThrow(/1 of the 4 × TC recorded on MO-1 \(2026-11-01\) is already closed on the ERP \(SF01\/MO\/9\)/);
    expect(lower.updates).toEqual([]);
    const all = fakeTx([row(1, "2026-11-01", 4)]);
    await expect(takeBackRecorded(all.tx as never, { dept: "Painting", mo: "MO-1", item: "TC", qty: 4, by: null })).rejects.toThrow(/4 of the 4 × TC .* are already closed on the ERP/);
    expect(all.deletes).toEqual([]);
  });

  it("refuses when the floor's records hold fewer than asked", async () => {
    const short = fakeTx([row(1, "2026-11-01", 1)]);
    await expect(takeBackRecorded(short.tx as never, { dept: "Painting", mo: "MO-1", item: "TC", qty: 2, by: null })).rejects.toThrow(/Only 1 pcs/);
  });
});

describe("settleLvBoxRows — the boxes a part's take-back un-closes on the Close-out log", () => {
  type Closeout = { id: number; qty: number; closeoutMo: string; status: string; notes: number };
  const OPEN = "MO to be close";
  /** The order's rows born of its paintings, newest first, and the rows split off them. */
  function boxTx(roots: Closeout[], kids: { id: number; qty: number; status: string }[] = [], skids: { id: number; status: string; skidOfId: number }[] = []) {
    const updates: { id: number; qty: number }[] = [];
    const deletes: number[] = [];
    const notes: { entryId: number; text: string }[] = [];
    const tx = {
      handoverEntry: { findMany: vi.fn(async () => [{ id: 1 }, { id: 2 }]) },
      closeoutEntry: {
        findMany: vi.fn(async (a: { where: { ledgerId?: unknown; splitFromId?: { in: number[] }; skidOfId?: { in: number[] } } }) =>
          a.where.skidOfId !== undefined ? skids.filter((k) => a.where.skidOfId!.in.includes(k.skidOfId))
            : a.where.splitFromId ? (a.where.splitFromId.in.includes(roots[0]?.id) ? kids : []) : roots.map((r) => ({ id: r.id, qty: r.qty, closeoutMo: r.closeoutMo, status: r.status, _count: { notes: r.notes } }))),
        update: vi.fn(async ({ where, data }: { where: { id: number }; data: { qty: number } }) => { updates.push({ id: where.id, qty: data.qty }); }),
        delete: vi.fn(async ({ where }: { where: { id: number } }) => { deletes.push(where.id); }),
        deleteMany: vi.fn(async ({ where }: { where: { id: { in: number[] } } }) => { deletes.push(...where.id.in); }),
      },
      closeoutNote: { create: vi.fn(async (a: { data: { entryId: number; text: string } }) => { notes.push(a.data); }) },
    };
    return { tx, updates, deletes, notes };
  }
  const painted = (paint: number, parts = true) => h.readLvUnit.mockResolvedValue({ state: { paint }, parts: parts ? [{}] : null });

  it("lowers the newest rows nobody worked to the boxes still painted in full", async () => {
    painted(4);
    // 3 + 5 closed on the log, 4 boxes still painted: the newest row gives up 3, the next 1
    const { tx, updates, deletes } = boxTx([{ id: 30, qty: 3, closeoutMo: "", status: OPEN, notes: 0 }, { id: 10, qty: 5, closeoutMo: "", status: OPEN, notes: 0 }]);
    await settleLvBoxRows(tx as never, "M-1");
    expect(deletes).toEqual([30]);
    expect(updates).toEqual([{ id: 10, qty: 4 }]);
  });

  it("counts what was split off a row, and leaves a cancelled row out", async () => {
    painted(6);
    // 4 on the row + 2 split off it = 6 closed, the cancelled 9 counts for nothing: level with the 6 painted
    const { tx, updates, deletes } = boxTx([{ id: 30, qty: 4, closeoutMo: "SF01/MO/1", status: "Done", notes: 0 }, { id: 10, qty: 9, closeoutMo: "", status: "Cancelled", notes: 1 }], [{ id: 31, qty: 2, status: OPEN }]);
    await settleLvBoxRows(tx as never, "M-1");
    expect(updates).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it("lowers a row the office worked too, with a note — one brought to nothing is cancelled, its MO and notes kept, and its open skid base row goes", async () => {
    painted(1);
    const { tx, updates, deletes, notes } = boxTx(
      [{ id: 30, qty: 2, closeoutMo: "SF01/MO/2", status: "Blocked", notes: 1 }, { id: 10, qty: 5, closeoutMo: "SF01/MO/1", status: OPEN, notes: 0 }],
      [],
      [{ id: 31, status: OPEN, skidOfId: 30 }, { id: 32, status: "Done", skidOfId: 30 }],
    );
    await settleLvBoxRows(tx as never, "M-1");
    expect(deletes).toEqual([31]);
    expect(updates).toEqual([{ id: 30, qty: 0 }, { id: 10, qty: 1 }]);
    expect(tx.closeoutEntry.update.mock.calls[0][0].data).toMatchObject({ status: "Cancelled", notes: { create: { text: expect.stringContaining("SF01/MO/2") } } });
    expect(notes).toEqual([expect.objectContaining({ entryId: 10, text: expect.stringContaining("5 → 1 boxes") })]);
  });

  it("refuses when only rows closed on the ERP hold the difference", async () => {
    painted(2);
    const { tx, updates, deletes } = boxTx([{ id: 30, qty: 5, closeoutMo: "SF01/MO/1", status: "Done", notes: 0 }]);
    await expect(settleLvBoxRows(tx as never, "M-1")).rejects.toThrow(/The Close-out log has 5 of M-1 closed, and only 2 would still be painted in every part — the rest of its rows are already closed on the ERP/);
    expect(updates).toEqual([]);
    expect(deletes).toEqual([]);
  });

  it("does nothing for an order made in one piece", async () => {
    painted(0, false);
    const { tx } = boxTx([{ id: 30, qty: 5, closeoutMo: "", status: OPEN, notes: 0 }]);
    await settleLvBoxRows(tx as never, "P-1");
    expect(tx.handoverEntry.findMany).not.toHaveBeenCalled();
  });

  it("is run by a part's painting taken back, never by a panel's or a transformer's", async () => {
    painted(0, false);
    const { MIRROR_STATUS } = await import("@/lib/domain/closeoutMirror");
    const part = fakeTx([row(1, "2026-11-01", 4, { item: "MB-DOOR" })]);
    part.tx.closeoutEntry.findUnique.mockImplementation(async () => ({ closeoutMo: "", status: MIRROR_STATUS, _count: { notes: 0 } }));
    await takeBackRecorded(part.tx as never, { dept: "Painting", mo: "MO-1", item: "MB-DOOR", qty: 1, by: null });
    expect(h.readLvUnit).toHaveBeenCalledWith(part.tx, "MO-1");
    h.readLvUnit.mockClear();
    for (const item of ["PNL", "TC"]) {
      const whole = fakeTx([row(1, "2026-11-01", 4, { item })]);
      whole.tx.closeoutEntry.findUnique.mockImplementation(async () => ({ closeoutMo: "", status: MIRROR_STATUS, _count: { notes: 0 } }));
      await takeBackRecorded(whole.tx as never, { dept: "Painting", mo: "MO-1", item, qty: 1, by: null });
    }
    expect(h.readLvUnit).not.toHaveBeenCalled();
  });
});
