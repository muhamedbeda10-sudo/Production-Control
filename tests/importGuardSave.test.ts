import { beforeEach, describe, expect, it, vi } from "vitest";

// The photo's Save (app/tracker/photoActions.ts) under the guard against a file counted twice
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
  dailyRightsOf: () => ({ tr: ["Cut", "Welding", "ShotBlast", "Painting", "Delivered"], lv: ["Punching", "Pressing", "Bending", "Painting"], attendance: [] }),
}));
vi.mock("@/lib/server/photoOutput", () => ({ photoOrders: h.photoOrders, photoDeptsOf: (_u: unknown, line: string) => (line === "LV" ? ["Punching", "Bending", "Painting"] : ["Cut", "Welding", "ShotBlast", "Painting"]) }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: vi.fn(async () => []), getSettings: vi.fn(async () => ({ leadCut: 4 })), getShiftHours: vi.fn(async () => ({ short: 8, overtime: 2 })) }));
vi.mock("@/lib/server/deptAttendance", () => ({ writeDeptDay: vi.fn() }));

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
  h.photoOrders.mockImplementation(async (line: string) => (line === "LV" ? LV_ORDERS : TR_ORDERS));
  for (const f of [h.recordOutput, h.recordGroupOutput, h.recordLvSheetOutput, h.recordLvPhotoOutput]) f.mockResolvedValue({ ok: true });
  h.prisma.importFile.findMany.mockResolvedValue([]);
  h.prisma.importFile.create.mockResolvedValue({ id: 9 });
  h.prisma.importFile.update.mockResolvedValue({ id: 9 });
  dayHolds([]);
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
