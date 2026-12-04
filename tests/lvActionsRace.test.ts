import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- mock harness for the LV panel actions' chain guard ----------------------
// The I/O boundary (Prisma, the Next cache, the auth guard, the plan windows,
// the Close-out mirror, the event log) is stubbed. The assertions are about WHERE
// the guard runs: inside the transaction that writes, behind a lock on the
// order, so two records on one MO cannot both read the same totals and both
// pass — and a refusal judged there writes nothing.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  /** Every call that matters, in the order it happened. */
  const trace: string[] = [];
  const tx = {
    $executeRaw: fn(),
    masterOrder: { findUnique: fn(), findMany: fn() },
    planSchedule: { groupBy: vi.fn(async () => []) },
    handoverEntry: { groupBy: fn(), create: fn(), aggregate: fn() },
  };
  return {
    trace,
    tx,
    prisma: {
      masterOrder: { findUnique: fn() },
      handoverEntry: { groupBy: fn(), create: fn() },
      plan: { upsert: fn() },
      $transaction: fn(),
    },
    revalidatePath: vi.fn(),
    requirePerm: vi.fn(),
    getPlanWindows: vi.fn(),
    getSettings: vi.fn(),
    slot: vi.fn(),
    datedSlot: vi.fn(),
    mirrorLedgerToCloseoutLog: vi.fn(),
    takeBackRecorded: vi.fn(),
    settleLvBoxRows: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/server/auth", () => ({ requirePerm: h.requirePerm }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: h.getPlanWindows, getSettings: h.getSettings }));
// the day and shift a record lands on — stubbed, so no test depends on the hour it runs at
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: h.slot, getDatedSlot: h.datedSlot }));
vi.mock("@/lib/server/closeoutMirror", () => ({ mirrorLedgerToCloseoutLog: h.mirrorLedgerToCloseoutLog }));
vi.mock("@/lib/server/takeBack", () => ({ takeBackRecorded: h.takeBackRecorded, settleLvBoxRows: h.settleLvBoxRows }));

import { recordLvGroupTotal, recordLvPhotoOutput, recordLvSheetOutput, recordLvTotal } from "@/app/lv/actions";
import { lvFloorOnlyRefusal } from "@/lib/domain/lv";
import { SHIFT_REQUIRED } from "@/lib/domain/recordingSlot";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  // every production record carries the shift the person picked (spec #130)
  fd.set("shift", "day");
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
/** A total typed on a stage's Floor page — where bending and painting are recorded. */
const floor = (fields: Record<string, string>) => form({ source: "floor", ...fields });

const clerk = { id: 3, name: "Clerk", isAdmin: false, perms: "lv.bending" };

/** The ledger's all-time totals per stage, as groupBy hands them back — a
 *  panel's rows, under its item code. */
function ledger(by: Record<string, number>, item = "PNL") {
  return Object.entries(by).map(([dept, qty]) => ({ item, dept, _sum: { qty } }));
}

/** The SQL of a $executeRaw tagged-template call, with its values in place. */
function sqlOf(call: unknown[]): string {
  const [strings, ...values] = call as [TemplateStringsArray, ...unknown[]];
  return strings.reduce((out, s, i) => out + s + (i < values.length ? String(values[i]) : ""), "");
}

beforeEach(() => {
  vi.clearAllMocks();
  h.trace.length = 0;
  h.requirePerm.mockResolvedValue({ user: clerk });
  h.getPlanWindows.mockResolvedValue([]);
  h.getSettings.mockResolvedValue({ leadCut: 0 });
  h.slot.mockResolvedValue({ dayISO: "2026-11-18", shift: "S9", date: new Date("2026-11-18T00:00:00.000Z") });
  h.datedSlot.mockImplementation(async (dayISO: string) => ({ dayISO, shift: null, date: new Date(`${dayISO}T00:00:00.000Z`) }));
  h.tx.handoverEntry.aggregate.mockImplementation(async () => { h.trace.push("day"); return { _sum: { qty: 0 } }; });
  h.prisma.plan.upsert.mockResolvedValue({ planNo: 0 });
  h.prisma.$transaction.mockImplementation(async (fn: (tx: typeof h.tx) => Promise<unknown>) => fn(h.tx));
  h.tx.$executeRaw.mockImplementation(async (...call: unknown[]) => { h.trace.push(`lock ${sqlOf(call)}`); return 1; });
  h.tx.masterOrder.findUnique.mockImplementation(async ({ where }: { where: { mo: string } }) => { h.trace.push(`order ${where.mo}`); return { bom: "LVB", planQty: 10, line: "LV" }; });
  h.tx.masterOrder.findMany.mockResolvedValue([]);
  h.tx.handoverEntry.groupBy.mockImplementation(async ({ where }: { where: { mo: string } }) => { h.trace.push(`ledger ${where.mo}`); return ledger({ Punching: 4 }); });
  h.tx.handoverEntry.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => { h.trace.push(`write ${data.mo} ${data.dept} ${data.qty}`); return { id: 1, ...data }; });
  h.mirrorLedgerToCloseoutLog.mockResolvedValue(undefined);
  h.takeBackRecorded.mockReset();
  h.takeBackRecorded.mockResolvedValue(undefined);
  h.settleLvBoxRows.mockReset();
  h.settleLvBoxRows.mockResolvedValue(undefined);
});

describe("every panel stage is recorded on its Floor page — the LV Plan Tracker only reads", () => {
  it("files a punch on the day it is typed and the shift the person picked (spec #130)", async () => {
    h.slot.mockResolvedValue({ dayISO: "2026-11-17", shift: null, date: new Date("2026-11-17T00:00:00.000Z") });
    expect(await recordLvTotal(floor({ stage: "Punching", mo: "P-100", total: "6", base: "4", shift: "night" }))).toEqual({ ok: true });
    expect(h.tx.handoverEntry.create).toHaveBeenCalledExactlyOnceWith({ data: expect.objectContaining({ date: new Date("2026-11-17T00:00:00.000Z"), shift: "S11", dept: "Punching", qty: 2 }) });
  });

  it("refuses a record with no shift picked — a cell, a merged row, a photo's and a report's — and writes nothing", async () => {
    const none = { shift: "" };
    expect(await recordLvTotal(floor({ stage: "Punching", mo: "P-100", total: "6", base: "4", ...none }))).toEqual({ ok: false, error: SHIFT_REQUIRED });
    expect(await recordLvGroupTotal(floor({ stage: "Punching", bom: "LVB", mos: "P-100", total: "6", ...none }))).toEqual({ ok: false, error: SHIFT_REQUIRED });
    expect(await recordLvPhotoOutput(form({ source: "photo", stage: "Punching", bom: "LVB", mos: "P-100", qty: "2", date: "2026-11-17", ...none }))).toEqual({ ok: false, error: SHIFT_REQUIRED });
    expect(await recordLvSheetOutput(form({ source: "sheet", stage: "Punching", mo: "P-100", item: "PNL", qty: "2", date: "2026-11-17", ...none }))).toEqual({ ok: false, error: SHIFT_REQUIRED });
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it.each([["Punching", "lv.punching", "6", "4"], ["Painting", "lv.painting", "3", "0"]] as const)("takes %s from its Floor page, behind the stage's key, and files it as the Floor's", async (stage, key, total, base) => {
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 4, Bending: 4 }));
    expect(await recordLvTotal(floor({ stage, mo: "P-100", total, base }))).toEqual({ ok: true });
    expect(h.requirePerm).toHaveBeenCalledWith(key);
    expect(h.tx.handoverEntry.create.mock.calls.map(([a]) => [a.data.dept, a.data.source])).toEqual([[stage, "floor"]]);
  });

  it("takes a bend from its Floor page and files it as the Floor's", async () => {
    expect(await recordLvTotal(floor({ stage: "Bending", mo: "P-100", total: "3", base: "0" }))).toEqual({ ok: true });
    expect(h.requirePerm).toHaveBeenCalledWith("lv.bending");
    expect(h.tx.handoverEntry.create.mock.calls.map(([a]) => [a.data.dept, a.data.qty, a.data.source])).toEqual([["Bending", 3, "floor"]]);
  });

  it.each(["Punching", "Pressing", "Bending", "Painting", "Delivered"] as const)("refuses %s typed on the tracker — a cell or a merged row — before the key or anything is read", async (stage) => {
    const cell = await recordLvTotal(form({ stage, mo: "P-100", item: stage === "Pressing" ? "MB-BOX" : "PNL", total: "4", base: "0" }));
    expect(cell).toEqual({ ok: false, error: lvFloorOnlyRefusal(stage) });
    if (stage !== "Pressing") expect(await recordLvGroupTotal(form({ stage, bom: "LVB", mos: "P-100", total: "4" }))).toEqual({ ok: false, error: lvFloorOnlyRefusal(stage) });
    expect(h.requirePerm).not.toHaveBeenCalled();
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("never records the panels' Delivered, from either screen — an admin corrects its rows on the Daily log", async () => {
    expect(await recordLvTotal(floor({ stage: "Delivered", mo: "P-100", total: "3", base: "0" }))).toEqual({ ok: false, error: lvFloorOnlyRefusal("Delivered") });
    expect(lvFloorOnlyRefusal("Delivered")).toContain("Daily log");
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("a panel is not welded: Welding is no stage, from either screen", async () => {
    expect(await recordLvTotal(floor({ stage: "Welding", mo: "P-100", total: "1" }))).toEqual({ ok: false, error: "Invalid stage." });
    expect(await recordLvGroupTotal(floor({ stage: "Welding", bom: "LVB", mos: "P-100", total: "1" }))).toEqual({ ok: false, error: "Invalid stage." });
    expect(h.requirePerm).not.toHaveBeenCalled();
  });
});

describe("recordLvTotal — a typed new total", () => {
  it("judges the stale check and the chain against the totals read under the lock", async () => {
    const res = await recordLvTotal(floor({ stage: "Bending", mo: "P-100", total: "4", base: "0" }));
    expect(res).toEqual({ ok: true });
    expect(h.trace[0]).toMatch(/^lock SELECT pg_advisory_xact_lock\(52613::int, hashtext\(P-100\)::int\)$/);
    expect(h.trace.at(-1)).toBe("write P-100 Bending 4");
    expect(h.prisma.handoverEntry.groupBy).not.toHaveBeenCalled();
  });

  it("refuses a total typed over a figure that moved meanwhile, and writes nothing", async () => {
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 4, Bending: 2 }));
    const res = await recordLvTotal(floor({ stage: "Bending", mo: "P-100", total: "4", base: "0" }));
    expect(res).toEqual({ ok: false, error: "This figure is now 2, not the 0 on your screen — someone recorded meanwhile. Refresh the page and type the total again." });
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("says when nothing changed, and when the chain refuses, without writing", async () => {
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 4, Bending: 4 }));
    expect(await recordLvTotal(floor({ stage: "Bending", mo: "P-100", total: "4" }))).toEqual({ ok: false, error: "Nothing changed — the total is already 4." });
    const over = await recordLvTotal(floor({ stage: "Bending", mo: "P-100", total: "6" }));
    expect(over.error).toMatch(/^Chain check: P-100 would have 6 bent but only 4 punched/);
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });
});

describe("a painting taken back on its Floor page — the panel's closing", () => {
  it("lowers the order's own painting records, so its Close-out row follows, and writes no negative row", async () => {
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 10, Bending: 10, Painting: 10 }));
    expect(await recordLvTotal(floor({ stage: "Painting", mo: "P-100", total: "4", base: "10" }))).toEqual({ ok: true });
    expect(h.requirePerm).toHaveBeenCalledWith("lv.painting");
    expect(h.takeBackRecorded).toHaveBeenCalledWith(h.tx, { dept: "Painting", mo: "P-100", item: "PNL", qty: 6, by: "Clerk", on: "the Floor" });
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
    expect(h.mirrorLedgerToCloseoutLog).not.toHaveBeenCalled();
  });

  it("still writes a correction row on a stage that is no closing, and a new row for more painted", async () => {
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 10, Bending: 10, Painting: 4 }));
    expect(await recordLvTotal(floor({ stage: "Bending", mo: "P-100", total: "8", base: "10" }))).toEqual({ ok: true });
    expect(await recordLvTotal(floor({ stage: "Painting", mo: "P-100", total: "6", base: "4" }))).toEqual({ ok: true });
    expect(h.tx.handoverEntry.create.mock.calls.map(([a]) => [a.data.dept, a.data.qty])).toEqual([["Bending", -2], ["Painting", 2]]);
    expect(h.takeBackRecorded).not.toHaveBeenCalled();
    expect(h.mirrorLedgerToCloseoutLog).toHaveBeenCalledTimes(2);
  });

  it("hands the office's refusal out as it is, nothing saved", async () => {
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 10, Bending: 10, Painting: 10 }));
    const { UserError } = await import("@/lib/server/errors");
    h.takeBackRecorded.mockRejectedValue(new UserError("The Closing row of 10 × PNL on P-100 (2026-11-12) is already being worked by the office (its ERP MO, status or a note) — an admin corrects it in the Daily log. Nothing was saved."));
    const res = await recordLvTotal(floor({ stage: "Painting", mo: "P-100", total: "4", base: "10" }));
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/already being worked by the office/);
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("on an order made part by part writes the correction row and settles the boxes the log closed", async () => {
    // a double meter box of 10, painted 6 by whole-box rows: a part has no painting rows of its own to lower
    h.tx.masterOrder.findUnique.mockResolvedValue({ bom: "MBB", planQty: 10, line: "LV", family: "MB", product: "DMB GI V2.3", mbKind: null });
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 6, Bending: 6, Painting: 6 }));
    expect(await recordLvTotal(floor({ stage: "Painting", mo: "M-1", item: "MB-DOOR", total: "4", base: "6" }))).toEqual({ ok: true });
    expect(h.tx.handoverEntry.create.mock.calls.map(([a]) => [a.data.item, a.data.dept, a.data.qty])).toEqual([["MB-DOOR", "Painting", -2]]);
    expect(h.settleLvBoxRows).toHaveBeenCalledWith(h.tx, "M-1");
    expect(h.takeBackRecorded).not.toHaveBeenCalled();
    expect(h.mirrorLedgerToCloseoutLog).not.toHaveBeenCalled();
    // what only worked rows would have to give up is refused, as the office's
    const { UserError } = await import("@/lib/server/errors");
    h.settleLvBoxRows.mockRejectedValue(new UserError("The Closing page has 6 of M-1 closed, and only 4 would still be painted in every part"));
    expect((await recordLvTotal(floor({ stage: "Painting", mo: "M-1", item: "MB-DOOR", total: "4", base: "6" }))).error).toMatch(/^The Closing page has 6 of M-1 closed/);
  });

  it("takes a merged row's lower painting off each order's own records", async () => {
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 5, Bending: 5, Painting: 5 }));
    // 10 painted over the two orders, the group total typed down to 7: off the last order filled first
    expect(await recordLvGroupTotal(floor({ stage: "Painting", bom: "LVB", mos: "P-200,P-100", total: "7", base: "10" }))).toEqual({ ok: true });
    expect(h.takeBackRecorded.mock.calls.map(([, a]) => [a.mo, a.item, a.qty])).toEqual([["P-100", "PNL", 3]]);
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });
});

describe("recordLvTotal — the press of a meter box's box and bottom cover", () => {
  /** A double meter box of 10: every part punched 4 by the whole-box rows, the box assy 3 more on its own. */
  const box = (own: { item: string; dept: string; qty: number }[] = [{ item: "MB-BOX", dept: "Punching", qty: 3 }]) => {
    h.tx.masterOrder.findUnique.mockResolvedValue({ bom: "MBB", planQty: 10, line: "LV", family: "MB", product: "DMB GI V2.3", mbKind: null });
    h.tx.handoverEntry.groupBy.mockResolvedValue([...ledger({ Punching: 4 }), ...own.map((r) => ({ item: r.item, dept: r.dept, _sum: { qty: r.qty } }))]);
  };

  it("writes the press as its own row on the part, under punching's key, up to what is punched", async () => {
    box();
    // punched 7 (4 whole + 3 own), pressed 4 (the whole-box rows): the cell shows 4
    expect(await recordLvTotal(floor({ stage: "Pressing", mo: "M-1", item: "MB-BOX", total: "7", base: "4" }))).toEqual({ ok: true });
    expect(h.requirePerm).toHaveBeenCalledWith("lv.punching");
    expect(h.tx.handoverEntry.create.mock.calls.map(([a]) => [a.data.mo, a.data.item, a.data.dept, a.data.qty])).toEqual([["M-1", "MB-BOX", "Pressing", 3]]);
    h.tx.handoverEntry.create.mockClear();
    const over = await recordLvTotal(floor({ stage: "Pressing", mo: "M-1", item: "MB-BOX", total: "8", base: "4" }));
    expect(over.error).toMatch(/^Chain check: M-1 DM Box assy would have 8 pressed but only 7 punched/);
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("reads the part's Punch as the punched, and bends only what is pressed", async () => {
    box();
    // the Punch half shows 7: one more punched lands as a Punching row on the part
    expect(await recordLvTotal(floor({ stage: "Punching", mo: "M-1", item: "MB-BOX", total: "8", base: "7" }))).toEqual({ ok: true });
    expect(h.tx.handoverEntry.create.mock.calls.map(([a]) => [a.data.item, a.data.dept, a.data.qty])).toEqual([["MB-BOX", "Punching", 1]]);
    h.tx.handoverEntry.create.mockClear();
    const bent = await recordLvTotal(floor({ stage: "Bending", mo: "M-1", item: "MB-BOX", total: "5", base: "0" }));
    expect(bent.error).toMatch(/would have 5 bent but only 4 pressed/);
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("refuses a press on another part, on the whole box and on a panel", async () => {
    box();
    expect((await recordLvTotal(floor({ stage: "Pressing", mo: "M-1", item: "MB-DOOR", total: "1" }))).error).toMatch(/Main doors is not pressed/);
    expect((await recordLvTotal(floor({ stage: "Pressing", mo: "M-1", total: "5" }))).error).toMatch(/M-1 is not pressed — the press is recorded on the Box assy and the Bottom cover assy/);
    h.tx.masterOrder.findUnique.mockResolvedValue({ bom: "LVB", planQty: 10, line: "LV" });
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 4 }));
    expect((await recordLvTotal(floor({ stage: "Pressing", mo: "P-100", total: "5" }))).error).toMatch(/P-100 is not pressed/);
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("takes no press through a merged row", async () => {
    expect(await recordLvGroupTotal(floor({ stage: "Pressing", bom: "MBB", mos: "M-1", total: "3" }))).toEqual({ ok: false, error: "Invalid stage." });
  });
});

describe("an LV order on hold takes no record until it is released", () => {
  const held = (mos: string[]) => h.tx.masterOrder.findUnique.mockImplementation(async ({ where }: { where: { mo: string } }) => ({ bom: "LVB", planQty: 10, line: "LV", holdAt: mos.includes(where.mo) ? new Date("2026-11-10T08:00:00Z") : null }));

  it("refuses a cell's total both ways, under the order's lock, and writes nothing", async () => {
    held(["P-100"]);
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 4, Bending: 2 }));
    for (const total of ["4", "1"]) {
      expect(await recordLvTotal(floor({ stage: "Bending", mo: "P-100", total, base: "2" }))).toEqual({ ok: false, error: "P-100 is on hold — release it on the Plan Tracker first." });
    }
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("leaves it out of a merged row's spread, and says so when the others have no room", async () => {
    held(["P-200"]);
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 5 }));
    // P-200 comes first and has room for 5 — on hold, the 3 go on P-100
    expect(await recordLvGroupTotal(floor({ stage: "Bending", bom: "LVB", mos: "P-200,P-100", total: "3" }))).toEqual({ ok: true });
    expect(h.tx.handoverEntry.create.mock.calls.map(([a]) => [a.data.mo, a.data.qty])).toEqual([["P-100", 3]]);
    h.tx.handoverEntry.create.mockClear();
    expect(await recordLvGroupTotal(floor({ stage: "Bending", bom: "LVB", mos: "P-200,P-100", total: "7" }))).toEqual({ ok: false, error: "Only 5 fit — the 2 MOs have no more room at bending (the stage before it, or the order quantity, is the limit). P-200 is on hold and is left as it is." });
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("refuses a merged row whose every MO is on hold", async () => {
    held(["P-100", "P-200"]);
    expect(await recordLvGroupTotal(floor({ stage: "Bending", bom: "LVB", mos: "P-200,P-100", total: "3" }))).toEqual({ ok: false, error: "Every order of LVB is on hold — release one on the Plan Tracker first." });
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });
});

describe("recordLvGroupTotal — a merged row's total over its MOs", () => {
  it("takes every MO's lock in sorted order before reading any of them", async () => {
    h.tx.handoverEntry.groupBy.mockImplementation(async ({ where }: { where: { mo: string } }) => { h.trace.push(`ledger ${where.mo}`); return ledger({ Punching: 5 }); });
    const res = await recordLvGroupTotal(floor({ stage: "Bending", bom: "LVB", mos: "P-200,P-100", total: "7" }));
    expect(res).toEqual({ ok: true });
    const locks = h.trace.filter((t) => t.startsWith("lock "));
    expect(locks).toEqual([
      "lock SELECT pg_advisory_xact_lock(52613::int, hashtext(P-100)::int)",
      "lock SELECT pg_advisory_xact_lock(52613::int, hashtext(P-200)::int)",
    ]);
    const firstRead = h.trace.findIndex((t) => t.startsWith("order ") || t.startsWith("ledger "));
    expect(firstRead).toBe(2);
    // no sheet placed either: the order given — P-200 fills its 5 first, P-100 takes the other 2
    expect(h.trace.filter((t) => t.startsWith("write "))).toEqual(["write P-200 Bending 5", "write P-100 Bending 2"]);
    expect(h.prisma.handoverEntry.groupBy).not.toHaveBeenCalled();
  });

  it("fills the MOs in the fill order, whatever order the screen sent them in", async () => {
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 5 }));
    const placed = (mo: string, id: number, sheetRow: number) => ({ mo, id, source: "November 2026", months: "November 2026", family: "", sheetMonth: "November 2026", sheetRow });
    h.tx.masterOrder.findMany.mockResolvedValue([placed("P-200", 1, 9), placed("P-100", 2, 4)]);
    const res = await recordLvGroupTotal(floor({ stage: "Bending", bom: "LVB", mos: "P-200,P-100", total: "7" }));
    expect(res).toEqual({ ok: true });
    expect(h.trace.filter((t) => t.startsWith("write "))).toEqual(["write P-100 Bending 5", "write P-200 Bending 2"]);
  });

  it("refuses the whole group inside the transaction when it no longer fits, and writes nothing", async () => {
    h.tx.handoverEntry.groupBy.mockResolvedValue(ledger({ Punching: 4, Bending: 4 }));
    const res = await recordLvGroupTotal(floor({ stage: "Bending", bom: "LVB", mos: "P-100,P-200", total: "9" }));
    expect(res).toEqual({ ok: false, error: "Only 8 fit — the 2 MOs have no more room at bending (the stage before it, or the order quantity, is the limit)." });
    expect(h.tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
    expect(h.mirrorLedgerToCloseoutLog).not.toHaveBeenCalled();
  });

  it("refuses a group whose MO left the BOM, in the same words as before", async () => {
    h.tx.masterOrder.findUnique.mockResolvedValue({ bom: "OTHER", planQty: 10, line: "LV" });
    const res = await recordLvGroupTotal(floor({ stage: "Bending", bom: "LVB", mos: "P-100", total: "9" }));
    expect(res).toEqual({ ok: false, error: "An MO in the group is no longer on this BOM — refresh the page." });
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });
});

describe("an import's line that only tops its day up is judged under the order's lock (lib/domain/importGuard.ts)", () => {
  const DAY = "2026-11-17";
  const sheet = (extra: Record<string, string> = {}) => form({ stage: "Punching", mo: "P-100", item: "PNL", qty: "2", date: DAY, ...extra });

  it("a report's line is written when the day still holds what the import read — and says what it added", async () => {
    h.tx.handoverEntry.aggregate.mockImplementation(async () => { h.trace.push("day"); return { _sum: { qty: 1 } }; });
    expect(await recordLvSheetOutput(sheet({ dayHolds: "1", importNote: "the day already held 1: 2 of the report's 3 added" }))).toEqual({ ok: true });
    // the lock, then the day's figure, then the order — nothing is read before the lock
    expect(h.trace.slice(0, 3)).toEqual([expect.stringMatching(/^lock /), "day", "order P-100"]);
    expect(h.tx.handoverEntry.aggregate.mock.calls[0][0].where).toEqual({
      date: { gte: new Date(`${DAY}T00:00:00.000Z`), lt: new Date("2026-11-18T00:00:00.000Z") }, dept: "Punching", item: "PNL", shift: "S9", mo: "P-100",
    });
    expect(h.tx.handoverEntry.create.mock.calls[0][0].data).toMatchObject({
      qty: 2, source: "sheet", date: new Date(`${DAY}T00:00:00.000Z`),
      note: "read from the daily report (Excel), checked before saving · the day already held 1: 2 of the report's 3 added",
    });
  });

  it("is refused, nothing written, when someone saved the same report meanwhile", async () => {
    h.tx.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 3 } });
    const res = await recordLvSheetOutput(sheet({ dayHolds: "1" }));
    expect(res).toEqual({ ok: false, error: expect.stringMatching(/now 3, not 1 — someone recorded meanwhile/) });
    expect(h.tx.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("a line added on top is judged against nothing", async () => {
    expect(await recordLvSheetOutput(sheet())).toEqual({ ok: true });
    expect(h.tx.handoverEntry.aggregate).not.toHaveBeenCalled();
    expect(h.tx.handoverEntry.create.mock.calls[0][0].data.note).toBe("read from the daily report (Excel), checked before saving");
  });

  it("a photo's row is judged on its order, one naming a BOM on the BOM's orders", async () => {
    const photo = (extra: Record<string, string>) => form({ stage: "Punching", bom: "LVB", mos: "P-100", qty: "1", date: DAY, dayHolds: "0", ...extra });
    expect(await recordLvPhotoOutput(photo({ dayScope: "mo" }))).toEqual({ ok: true });
    expect(h.tx.handoverEntry.aggregate.mock.calls[0][0].where).toMatchObject({ dept: "Punching", item: "PNL", mo: "P-100" });
    expect(await recordLvPhotoOutput(photo({ dayScope: "bom" }))).toEqual({ ok: true });
    expect(h.tx.handoverEntry.aggregate.mock.calls[1][0].where).toMatchObject({ dept: "Punching", item: "PNL", OR: [{ bom: "LVB" }, { mo: { in: ["P-100"] } }] });
    h.tx.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 1 } });
    expect(await recordLvPhotoOutput(photo({ dayScope: "bom" }))).toEqual({ ok: false, error: expect.stringMatching(/someone recorded meanwhile/) });
  });
});
