import { beforeEach, describe, expect, it, vi } from "vitest";

// The daily report's and the photo's Save (app/tracker/sheetActions.ts,
// photoActions.ts) under the guard against a file counted twice
// (lib/domain/importGuard.ts) — against a stubbed database, with the Floor's
// own writes stubbed: what each line is sent to add once the day's own pieces
// are counted, what is refused, and what is kept of the file.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      importFile: { findMany: fn(), create: fn(), update: fn() },
      handoverEntry: { groupBy: fn() },
      $transaction: fn(),
    },
    me: fn(),
    recordOutput: fn(),
    recordGroupOutput: fn(),
    recordLvSheetOutput: fn(),
    recordLvPhotoOutput: fn(),
    dailyOrders: fn(),
    photoOrders: fn(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: h.me, requirePerm: vi.fn(async () => ({ user: { name: "Sara" } })) }));
vi.mock("@/lib/server/outputGuard", () => ({ ChainRefused: class extends Error {}, sameTotal: (a: number, b: number) => Math.abs(a - b) < 1e-6 }));
vi.mock("@/app/worklist/actions", () => ({ recordOutput: h.recordOutput, recordGroupOutput: h.recordGroupOutput }));
vi.mock("@/app/lv/actions", () => ({ recordLvSheetOutput: h.recordLvSheetOutput, recordLvPhotoOutput: h.recordLvPhotoOutput }));
vi.mock("@/lib/server/dailySheet", () => ({
  dailyOrders: h.dailyOrders,
  dailyRightsOf: () => ({ tr: ["Cut", "Welding", "ShotBlast", "Painting", "Delivered"], lv: ["Punching", "Pressing", "Bending", "Painting"], attendance: [] }),
}));
vi.mock("@/lib/server/photoOutput", () => ({ photoOrders: h.photoOrders, photoDeptsOf: (_u: unknown, line: string) => (line === "LV" ? ["Punching", "Bending", "Painting"] : ["Cut", "Welding", "ShotBlast", "Painting"]) }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: vi.fn(async () => []), getSettings: vi.fn(async () => ({ leadCut: 4 })), getShiftHours: vi.fn(async () => ({ short: 8, overtime: 2 })) }));
vi.mock("@/lib/server/deptAttendance", () => ({ writeDeptDay: vi.fn() }));
// the file's seal (the server's word on its hash) is tested on its own (tests/uploadSafety.test.ts): here every file is sealed
vi.mock("@/lib/server/importFiles", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/server/importFiles")>();
  const { importFileRef } = await import("@/lib/domain/importGuard");
  return { ...actual, sealedFileRef: (x: unknown) => importFileRef(x) };
});

import { saveDailySheet } from "@/app/tracker/sheetActions";
import { savePhotoOutput } from "@/app/tracker/photoActions";
import { SHIFT_REQUIRED } from "@/lib/domain/recordingSlot";

const DAY = "2026-11-17";
const SHA = "a".repeat(64);
const FILE = { sha256: SHA, name: "Daily 17 Nov.xlsx", size: 2048 };
const SARA = { id: 3, name: "Sara", isAdmin: false };
const ADMIN = { id: 1, name: "Beda", isAdmin: true };
const TR_ORDERS = [{ mo: "MO-1", bom: "B1", kva: "500", required: 10, onHold: false }, { mo: "MO-2", bom: "B1", kva: "500", required: 10, onHold: false }];
const LV_ORDERS = [{ mo: "LV-1", bom: "LVB", kva: null, required: 5, onHold: false, parts: [] }];

/** What the Daily log already holds, as the day's groupBy hands it back. */
/** What the Daily log holds on the day — on the day shift, unless a row says another. */
const dayHolds = (rows: { dept: string; item: string; mo: string; bom: string; qty: number; day?: string; shift?: string | null }[]) =>
  h.prisma.handoverEntry.groupBy.mockResolvedValue(rows.map((r) => ({ date: new Date(`${r.day ?? DAY}T00:00:00.000Z`), dept: r.dept, item: r.item, mo: r.mo, bom: r.bom, shift: r.shift === undefined ? "S9" : r.shift, _sum: { qty: r.qty } })));
/** An earlier save from this very file. */
const savedBefore = (o: Record<string, unknown> = {}) =>
  h.prisma.importFile.findMany.mockImplementation(async (q: { where: { sha256?: { in: string[] }; id?: unknown; byId?: number } }) =>
    q.where.byId !== undefined ? [] : [{ id: 4, sha256: q.where.sha256!.in[0], createdAt: new Date("2026-11-18T09:00:00Z"), by: "Ali", about: `the report of ${DAY}`, lines: 3, again: false, ...o }]);
/** The fields a Floor write was sent. */
const sent = (mock: { mock: { calls: unknown[][] } }, i = 0) => Object.fromEntries((mock.mock.calls[i][0] as FormData).entries());

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-11-20T10:00:00Z"), toFake: ["Date"] });
  h.me.mockResolvedValue(SARA);
  h.dailyOrders.mockResolvedValue({ tr: TR_ORDERS, lv: LV_ORDERS });
  h.photoOrders.mockImplementation(async (line: string) => (line === "LV" ? LV_ORDERS : TR_ORDERS));
  for (const f of [h.recordOutput, h.recordGroupOutput, h.recordLvSheetOutput, h.recordLvPhotoOutput]) f.mockResolvedValue({ ok: true });
  h.prisma.importFile.findMany.mockResolvedValue([]);
  h.prisma.importFile.create.mockResolvedValue({ id: 9 });
  h.prisma.importFile.update.mockResolvedValue({ id: 9 });
  dayHolds([]);
});

describe("the daily report's Save", () => {
  const tr = [{ key: "t1", mo: "MO-1", item: "CF", dept: "Cut", qty: 5 }, { key: "t2", mo: "MO-1", item: "CF", dept: "Welding", qty: 3 }];
  const lv = [{ key: "l1", mo: "LV-1", item: "PNL", step: "Punching", qty: 2 }];
  const save = (extra: Record<string, unknown> = {}) => saveDailySheet({ dayISO: DAY, shift: "day", tr, lv, attendance: [], file: FILE, ...extra });

  it("adds every line on a day that holds nothing, judged against the empty day, and keeps the file", async () => {
    const r = await save();
    expect(r).toMatchObject({ ok: true, importId: 9 });
    expect(r.results).toEqual([{ key: "t1", ok: true, added: 5 }, { key: "t2", ok: true, added: 3 }, { key: "l1", ok: true, added: 2 }]);
    expect(sent(h.recordOutput)).toMatchObject({ mo: "MO-1", dept: "Cut", qty: "5", dayHolds: "0", source: "sheet", date: DAY, shift: "S9" });
    expect(sent(h.recordOutput)).not.toHaveProperty("importNote");
    expect(sent(h.recordLvSheetOutput)).toMatchObject({ mo: "LV-1", stage: "Punching", item: "PNL", qty: "2", dayHolds: "0" });
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ kind: "daily-sheet", sha256: SHA, fileName: FILE.name, size: 2048, line: null, about: `the report of ${DAY}`, lines: 3, again: false, byId: 3, by: "Sara" });
  });

  it("refuses production lines with no shift picked, before anything is written; a report of attendance alone needs none (spec #130)", async () => {
    expect(await save({ shift: undefined })).toEqual({ ok: false, error: SHIFT_REQUIRED, results: [] });
    expect(h.recordOutput).not.toHaveBeenCalled();
    expect(h.recordLvSheetOutput).not.toHaveBeenCalled();
    expect((await save({ shift: undefined, tr: [], lv: [], attendance: [{ key: "a1", dept: "Cut", roster: null, present: 0, absent: null, overtime: 0 }] })).error).not.toBe(SHIFT_REQUIRED);
  });

  it("adds nothing when the same report is saved again — from this file or another copy of it — and keeps no second row", async () => {
    dayHolds([{ dept: "Cut", item: "CF", mo: "MO-1", bom: "B1", qty: 5 }, { dept: "Welding", item: "CF", mo: "MO-1", bom: "B1", qty: 3 }, { dept: "Punching", item: "PNL", mo: "LV-1", bom: "LVB", qty: 2 }]);
    savedBefore();
    const r = await save();
    expect(r.ok).toBe(true);
    expect(r.results.map((x) => [x.ok, x.added])).toEqual([[true, 0], [true, 0], [true, 0]]);
    expect(r.results[0].note).toMatch(/already on the Daily log for this day \(5\)/);
    expect(h.recordOutput).not.toHaveBeenCalled();
    expect(h.recordLvSheetOutput).not.toHaveBeenCalled();
    expect(h.prisma.importFile.create).not.toHaveBeenCalled();
  });

  it("reads what the day holds on the shift picked alone: the night's report is not the day shift's (spec #130)", async () => {
    dayHolds([{ dept: "Cut", item: "CF", mo: "MO-1", bom: "B1", qty: 5 }]);
    const r = await save({ shift: "night", tr: [tr[0]], lv: [] });
    expect(r.results).toEqual([{ key: "t1", ok: true, added: 5 }]);
    expect(sent(h.recordOutput)).toMatchObject({ qty: "5", dayHolds: "0", shift: "S11" });
  });

  it("adds only what the day does not hold yet, and the row says so", async () => {
    dayHolds([{ dept: "Cut", item: "CF", mo: "MO-1", bom: "B1", qty: 2 }]);
    const r = await save();
    expect(r.results[0]).toEqual({ key: "t1", ok: true, added: 3, note: "the day already held 2: 3 of the report's 5 added" });
    expect(sent(h.recordOutput)).toMatchObject({ qty: "3", dayHolds: "2", importNote: "the day already held 2: 3 of the report's 5 added" });
  });

  it("holds the rule without being asked: a save that names no file and no choice still tops up", async () => {
    dayHolds([{ dept: "Cut", item: "CF", mo: "MO-1", bom: "B1", qty: 5 }]);
    const r = await saveDailySheet({ dayISO: DAY, shift: "day", tr: [tr[0]], lv: [], attendance: [] });
    expect(r.results).toMatchObject([{ ok: true, added: 0 }]);
    expect(h.recordOutput).not.toHaveBeenCalled();
    expect(h.prisma.importFile.create).not.toHaveBeenCalled();
  });

  it("on top: anyone's choice on a new file, refused whole on one already saved from, an admin's there — and kept as such", async () => {
    dayHolds([{ dept: "Cut", item: "CF", mo: "MO-1", bom: "B1", qty: 5 }]);
    const fresh = await save({ onDay: "add", tr: [tr[0]], lv: [] });
    expect(fresh.results).toEqual([{ key: "t1", ok: true, added: 5, note: "added on top of the day's 5 (chosen at import)" }]);
    expect(sent(h.recordOutput)).toMatchObject({ qty: "5", importNote: "added on top of the day's 5 (chosen at import)" });
    expect(sent(h.recordOutput)).not.toHaveProperty("dayHolds");
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ again: false });

    vi.clearAllMocks();
    savedBefore();
    const refused = await save({ onDay: "add" });
    expect(refused).toEqual({ ok: false, error: expect.stringMatching(/This report was already saved from .*by Ali.*only an admin/), results: [] });
    expect(h.recordOutput).not.toHaveBeenCalled();

    h.me.mockResolvedValue(ADMIN);
    const forced = await save({ onDay: "add", tr: [tr[0]], lv: [] });
    expect(forced.results).toMatchObject([{ ok: true, added: 5 }]);
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ again: true, by: "Beda" });
  });

  it("finishes a report half saved: the popup's own earlier save is not 'before', its lines are part of the report", async () => {
    // t1 (5) was saved by this popup a moment ago; a second line of the same order, item and stage is saved now
    dayHolds([{ dept: "Cut", item: "CF", mo: "MO-1", bom: "B1", qty: 5 }]);
    h.prisma.importFile.findMany.mockImplementation(async (q: { where: { byId?: number; id?: { notIn?: number[] } } }) =>
      q.where.byId !== undefined ? [{ id: 9, sha256: SHA }] : q.where.id?.notIn?.includes(9) ? [] : [{ id: 9, sha256: SHA, createdAt: new Date(), by: "Sara", about: "", lines: 1, again: false }]);
    const r = await saveDailySheet({
      dayISO: DAY, shift: "day", tr: [{ key: "t3", mo: "MO-1", item: "CF", dept: "Cut", qty: 2 }], lv: [], attendance: [],
      file: { ...FILE, importId: 9 }, onDay: "add", done: { tr: [{ mo: "MO-1", item: "CF", dept: "Cut", qty: 5 }] },
    });
    // "on top" is not refused: the only save from this file is this popup's own
    expect(r.results).toMatchObject([{ ok: true, added: 2 }]);
    expect(h.prisma.importFile.update).toHaveBeenCalledWith({ where: { id: 9 }, data: { lines: { increment: 1 } } });
    expect(h.prisma.importFile.create).not.toHaveBeenCalled();

    vi.clearAllMocks();
    const topUp = await saveDailySheet({
      dayISO: DAY, shift: "day", tr: [{ key: "t3", mo: "MO-1", item: "CF", dept: "Cut", qty: 2 }], lv: [], attendance: [],
      file: { ...FILE, importId: 9 }, done: { tr: [{ mo: "MO-1", item: "CF", dept: "Cut", qty: 5 }] },
    });
    expect(topUp.results).toMatchObject([{ ok: true, added: 2 }]);
    expect(sent(h.recordOutput)).toMatchObject({ qty: "2", dayHolds: "5" });
  });

  it("a line refused by the Floor leaves the others judged against the day as it was", async () => {
    const two = [{ key: "a", mo: "MO-1", item: "CF", dept: "Cut", qty: 3 }, { key: "b", mo: "MO-1", item: "CF", dept: "Cut", qty: 2 }];
    h.recordOutput.mockResolvedValueOnce({ ok: false, error: "Only 0 fit." }).mockResolvedValueOnce({ ok: true });
    const r = await save({ tr: two, lv: [] });
    expect(r.results).toEqual([{ key: "a", ok: false, error: "Only 0 fit." }, { key: "b", ok: true, added: 2 }]);
    expect(sent(h.recordOutput, 1)).toMatchObject({ qty: "2", dayHolds: "0" });
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ lines: 1 });
  });
});

describe("the photo's Save", () => {
  const files = [{ sha256: "f".repeat(64), name: "IMG_1.jpg", size: 900 }];
  const rows = [
    { key: "p1", target: "MO-1", item: "TC", dept: "Cut", qty: 4, dayISO: DAY, sheet: 0 },
    { key: "p2", target: "B1", item: "CB", dept: "Cut", qty: 6, dayISO: DAY, sheet: 0 },
  ];

  it("refuses a photo's rows with no shift picked, nothing written (spec #130)", async () => {
    expect(await savePhotoOutput(rows, "TR", { files })).toEqual({ ok: false, error: SHIFT_REQUIRED, results: [] });
    expect(h.recordOutput).not.toHaveBeenCalled();
    expect(h.recordGroupOutput).not.toHaveBeenCalled();
  });

  it("tops up a row on its order and a row on its BOM's orders, and keeps the photo", async () => {
    dayHolds([{ dept: "Cut", item: "TC", mo: "MO-1", bom: "B1", qty: 1 }, { dept: "Cut", item: "CB", mo: "MO-2", bom: "B1", qty: 6 }]);
    const r = await savePhotoOutput(rows, "TR", { shift: "day", files });
    expect(r.results).toEqual([
      { key: "p1", ok: true, added: 3, note: "the day already held 1: 3 of the report's 4 added" },
      { key: "p2", ok: true, added: 0, note: `already on the Daily log for ${DAY} (6) — nothing added` },
    ]);
    expect(sent(h.recordOutput)).toMatchObject({ mo: "MO-1", item: "TC", qty: "3", dayHolds: "1", source: "photo" });
    expect(h.recordGroupOutput).not.toHaveBeenCalled();
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ kind: "photo", sha256: files[0].sha256, line: "TR", lines: 1, again: false, about: `Fabrication · ${DAY}` });
    expect(r.importIds).toEqual([9]);
  });

  it("spreads a BOM's row with the figure its orders must still hold", async () => {
    dayHolds([{ dept: "Cut", item: "CB", mo: "MO-2", bom: "B1", qty: 2 }]);
    await savePhotoOutput([rows[1]], "TR", { shift: "day", files });
    expect(sent(h.recordGroupOutput)).toMatchObject({ bom: "B1", mos: "MO-1,MO-2", item: "CB", qty: "4", dayHolds: "2", source: "photo" });
  });

  it("refuses 'on top' of a photo already saved from to anyone but an admin", async () => {
    savedBefore({ about: "Fabrication" });
    expect(await savePhotoOutput(rows, "TR", { shift: "day", files, onDay: "add" })).toEqual({ ok: false, error: expect.stringMatching(/This photo was already saved from .*only an admin/), results: [] });
    expect(h.recordOutput).not.toHaveBeenCalled();
    h.me.mockResolvedValue(ADMIN);
    expect((await savePhotoOutput(rows, "TR", { shift: "day", files, onDay: "add" })).results.map((x) => x.added)).toEqual([4, 6]);
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ again: true });
  });

  it("holds the same rule on the LV line: a panel's row on its order, or on its BOM's orders", async () => {
    dayHolds([{ dept: "Bending", item: "PNL", mo: "LV-1", bom: "LVB", qty: 1 }]);
    const r = await savePhotoOutput([
      { key: "q1", target: "LV-1", item: "", dept: "Bending", qty: 1, dayISO: DAY, sheet: 0 },
      { key: "q2", target: "LVB", item: "", dept: "Punching", qty: 2, dayISO: DAY, sheet: 0 },
    ], "LV", { shift: "day", files });
    expect(r.results).toMatchObject([{ key: "q1", ok: true, added: 0 }, { key: "q2", ok: true, added: 2 }]);
    expect(h.recordLvPhotoOutput).toHaveBeenCalledTimes(1);
    expect(sent(h.recordLvPhotoOutput)).toMatchObject({ stage: "Punching", bom: "LVB", mos: "LV-1", qty: "2", dayHolds: "0", dayScope: "bom", source: "photo" });
    expect(h.prisma.importFile.create.mock.calls[0][0].data).toMatchObject({ kind: "photo", line: "LV", lines: 1 });
  });
});
