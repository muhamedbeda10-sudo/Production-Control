import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- what follows a Daily log row when it is edited or deleted ---------------
// Its row on the Close-out log (while the office has not closed it), the open
// return a return's own row stands for, and the physical chain check — all in
// the same transaction as the write.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: { handoverEntry: { findUnique: fn(), findMany: fn(), update: fn(), delete: fn() }, returnEntry: { findMany: fn() }, $transaction: fn() },
    revalidatePath: vi.fn(),
    checkOutputChain: vi.fn(),
    requireDeptEdit: vi.fn(),
    requirePerm: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: h.checkOutputChain, recheckChainLocked: async () => {}, ChainRefused: class extends Error {}, lockOrder: async () => {}, lockOrders: async () => {}, orderLockKey: (r: { mo?: string | null; bom: string }) => (r.mo ?? "").trim() || `bom:${r.bom}`, sameTotal: (a: number, b: number) => Math.abs(a - b) < 1e-6 }));
vi.mock("@/lib/server/auth", () => ({ requireDeptEdit: h.requireDeptEdit, requirePerm: h.requirePerm, requireAdmin: () => h.requirePerm() }));

import { bulkSetHandoverDate, deleteHandover, updateHandover } from "@/app/handover/actions";
import { UNLINKED_NOTE } from "@/lib/server/closeoutMirror";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

/** What the transaction body actually did, in order. */
const calls: string[] = [];
/** The returns taken back with a deleted row, by the filter used. */
const returnDeletes: Record<string, unknown>[] = [];

/** The Close-out row linked to the ledger row under test, if any — a painting
 *  record's row on the Close-out log follows the record while it is untouched. */
let closeoutRow: { id: number; qty?: number; closeoutMo: string; status: string; _count: { notes: number } } | null = null;

const paintRow = {
  id: 7, dept: "Painting", bom: "25301", mo: "MO/1", item: "TN", qty: 3, note: null, date: new Date("2026-09-01T00:00:00Z"),
};

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  returnDeletes.length = 0;
  h.requireDeptEdit.mockResolvedValue({ user: { name: "tester" } });
  h.requirePerm.mockResolvedValue({ user: { name: "tester" } });
  h.checkOutputChain.mockResolvedValue(null);
  h.prisma.handoverEntry.findUnique.mockResolvedValue(paintRow);
  h.prisma.returnEntry.findMany.mockResolvedValue([]);
  closeoutRow = null;
  h.prisma.$transaction.mockImplementation((body: (tx: unknown) => Promise<unknown>) =>
    body({
      handoverEntry: {
        update: async () => { calls.push("ledger.update"); },
        updateMany: async () => { calls.push("ledger.updateMany"); return { count: 1 }; },
        delete: async () => { calls.push("ledger.delete"); },
        findUnique: async () => ({ mo: "PF01/MO/5", item: "TN" }),
      },
      returnEntry: { deleteMany: async (a: { where: Record<string, unknown> }) => { returnDeletes.push(a.where); return { count: 1 }; } },
      closeoutEntry: {
        // by its ledger row (the link), or by its own id (the family of a worked row, with its quantity and notes)
        findUnique: async (a: { where: { ledgerId?: number; id?: number } }) => (a.where.ledgerId !== undefined || !closeoutRow ? closeoutRow : { id: closeoutRow.id, qty: paintRow.qty, closeoutMo: closeoutRow.closeoutMo, status: closeoutRow.status, notes: [] }),
        update: async (a: { data: Record<string, unknown> }) => { calls.push(`closeout.update ${JSON.stringify(a.data)}`); },
        delete: async () => { calls.push("closeout.delete"); },
        deleteMany: async (a: { where: { id: { in: number[] } } }) => { calls.push(`closeout.deleteMany ${a.where.id.in.join(",")}`); return { count: a.where.id.in.length }; },
        // the family walk: on a delete the rows split off or made beside it; on fewer pieces the split rows, then a row's skid base rows
        findMany: async (a: { where: { OR?: [{ splitFromId: { in: number[] } }, { skidOfId: { in: number[] } }]; splitFromId?: { in: number[] }; skidOfId?: number } }) =>
          a.where.OR ? (a.where.OR[0].splitFromId.in.includes(40) ? splitKids : []) : [],
      },
      closeoutNote: { create: async (a: { data: { entryId: number } }) => { calls.push(`closeout.note ${a.data.entryId}`); }, findMany: async () => [] },
    })
  );
});

const untouched = { id: 40, qty: 3, closeoutMo: "", status: "MO to be close", _count: { notes: 0 } };
const worked = { id: 40, qty: 3, closeoutMo: "SF01/MO/1", status: "MO to be close", _count: { notes: 0 } };
const done = { id: 40, qty: 3, closeoutMo: "SF01/MO/1", status: "Done", _count: { notes: 1 } };
let splitKids: { id: number; status: string }[] = [];

describe("the row's Close-out row follows it", () => {
  it("is deleted with its closing while it is not Done — untouched or worked", async () => {
    // the planner's rule: a closing taken back off the daily log takes its
    // open row off the Close-out log too, MO linked or not
    splitKids = [];
    closeoutRow = untouched;
    await deleteHandover(form({ id: "7" }));
    expect(calls).toEqual(["closeout.deleteMany 40", "ledger.delete"]);
    calls.length = 0;
    closeoutRow = worked;
    await deleteHandover(form({ id: "7" }));
    expect(calls).toEqual(["closeout.deleteMany 40", "ledger.delete"]);
  });
  it("keeps a Done row, unlinked with a note saying why, and deletes the open rest split off it", async () => {
    closeoutRow = done;
    splitKids = [{ id: 41, status: "MO to be close" }, { id: 42, status: "Done" }];
    await deleteHandover(form({ id: "7" }));
    splitKids = [];
    // the Done row and the Done row split off it both keep the order their closing was on
    const kept = `closeout.update ${JSON.stringify({ ledgerId: null, splitFromId: null, orderMo: "PF01/MO/5", orderItem: "TN", notes: { create: { text: UNLINKED_NOTE, recordedBy: null } } })}`;
    expect(calls).toEqual(["closeout.deleteMany 41", kept, kept, "ledger.delete"]);
  });
  it("takes the row's new quantity and date while untouched, and not after", async () => {
    closeoutRow = untouched;
    await updateHandover(form({ id: "7", qty: "2", date: "2026-09-10" }));
    expect(calls).toEqual(["ledger.update", 'closeout.update {"qty":2,"date":"2026-09-10T00:00:00.000Z"}']);
    calls.length = 0;
    // worked: another day or more pieces leave it; fewer pieces come off it, with a note — until it is marked Done
    closeoutRow = worked;
    await updateHandover(form({ id: "7", qty: "3", date: "2026-09-12" }));
    expect(calls).toEqual(["ledger.update"]);
    calls.length = 0;
    expect(await updateHandover(form({ id: "7", qty: "2" }))).toEqual({ ok: true });
    expect(calls).toEqual(["ledger.update", 'closeout.update {"qty":2}', "closeout.note 40"]);
    calls.length = 0;
    closeoutRow = done;
    expect(await updateHandover(form({ id: "7", qty: "2" }))).toEqual({ ok: true, notice: expect.stringContaining("1 piece is already closed on the ERP on SF01/MO/1") });
    expect(calls).toEqual(["ledger.update"]);
  });
});

describe("deleteHandover and updateHandover — a tank row is a quantity like any other", () => {
  it("drops the row, and stops at the physical chain first", async () => {
    expect(await deleteHandover(form({ id: "7" }))).toEqual({ ok: true });
    expect(calls).toEqual(["ledger.delete"]);
    calls.length = 0;
    h.checkOutputChain.mockResolvedValue("Chain check: welded must stay ≤ cut.");
    expect(await deleteHandover(form({ id: "7" }))).toEqual({ ok: false, error: "Chain check: welded must stay ≤ cut." });
    expect(calls).toEqual([]);
  });

  it("takes a smaller and a bigger quantity", async () => {
    expect(await updateHandover(form({ id: "7", qty: "1" }))).toEqual({ ok: true });
    expect(await updateHandover(form({ id: "7", qty: "9" }))).toEqual({ ok: true });
    expect(calls).toEqual(["ledger.update", "ledger.update"]);
  });

  it("re-dates several rows in one write", async () => {
    const weldRow = { id: 8, dept: "Welding", item: "TN", mo: "MO/2", qty: 2, note: null, date: new Date("2026-09-02T00:00:00Z") };
    h.prisma.handoverEntry.findMany.mockResolvedValue([paintRow, weldRow]);
    expect(await bulkSetHandoverDate(form({ ids: "7,8", date: "2026-09-10" }))).toEqual({ ok: true, updated: 2 });
    expect(calls).toEqual(["ledger.updateMany"]);
  });
});

describe("a return's own row on the Daily log", () => {
  const returnRow = { id: 8, dept: "Cut", bom: "25301", mo: "MO/1", item: "TN", qty: -2, note: "returned", source: "return", date: new Date("2026-09-02T00:00:00Z") };

  it("takes the open return back with it when it is deleted", async () => {
    h.prisma.handoverEntry.findUnique.mockResolvedValue(returnRow);
    const res = await deleteHandover(form({ id: "8" }));
    expect(res.ok).toBe(true);
    expect(returnDeletes).toEqual([{ handoverId: 8, status: "open" }]);
    expect(calls.at(-1)).toBe("ledger.delete");
  });

  it("stays once its pieces were re-delivered — the re-delivery would count pieces never taken off", async () => {
    h.prisma.handoverEntry.findUnique.mockResolvedValue(returnRow);
    h.prisma.returnEntry.findMany.mockResolvedValue([{ mo: "MO/1", bom: "25301", item: "TN", qty: 2 }]);
    const res = await deleteHandover(form({ id: "8" }));
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/re-delivered since/);
    expect(calls).toEqual([]);
    expect(returnDeletes).toEqual([]);
  });
});
