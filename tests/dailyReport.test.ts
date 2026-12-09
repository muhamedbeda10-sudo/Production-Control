import { describe, it, expect, vi, beforeEach } from "vitest";

// The daily report's gathering (lib/server/dailyReport.ts): each order's units
// made by the day and the day before, its weekly plan's day and last day, and
// what reached Finished Goods — both lines.

const h = vi.hoisted(() => ({
  prisma: { handoverEntry: { groupBy: vi.fn(), findMany: vi.fn() }, planSchedule: { findMany: vi.fn() } },
  orders: { TR: [] as unknown[], LV: [] as unknown[] },
  closed: vi.fn(),
  engine: null as unknown[] | null,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/loads", () => ({ loadMasterOrdersOf: vi.fn(async (line: "TR" | "LV") => h.orders[line]) }));
vi.mock("@/lib/server/closeoutClosings", () => ({ closedOf: vi.fn(async () => h.closed) }));
// no engine inputs: the old count (the engine's own figures are tested in lib/tracking/oldTracker.test.ts)
vi.mock("@/lib/server/tracking", () => ({ engineDailyOrders: vi.fn(async () => h.engine) }));

import { getDailyReport } from "@/lib/server/dailyReport";

const base = { createdAt: new Date("2026-01-01"), closedAt: null, autoClosedAt: null, soi: "S00908-1", fgCode: null, status: "open", holdAt: null, excludedItems: null, includedItems: null, kva: "1000", rating: null, ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, ospEncloser: 0, family: "", product: null, mbKind: null, months: "", source: null };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

beforeEach(() => {
  vi.clearAllMocks();
  h.engine = null;
  h.orders.TR = [{ ...base, mo: "MO-1", bom: "14005E13M11", planQty: 10, line: "TR" }];
  h.orders.LV = [{ ...base, mo: "LV-1", bom: "P1", product: "Panel", planQty: 4, line: "LV", months: "November 2026", soi: null }];
  // the final stages before the day, and the day's own rows
  h.prisma.handoverEntry.groupBy.mockResolvedValue([
    ...["TC", "TN", "CB"].map((item) => ({ mo: "MO-1", dept: "Painting", item, _sum: { qty: 4 } })),
    { mo: "MO-1", dept: "ShotBlast", item: "CF", _sum: { qty: 4 } },
    { mo: "LV-1", dept: "Painting", item: "PNL", _sum: { qty: 3 } },
  ]);
  // the day's rows as recorded, oldest first: a set finished on each shift
  const set = (shift: string) => [
    ...["TC", "TN", "CB"].map((item) => ({ mo: "MO-1", dept: "Painting", item, qty: 1, shift })),
    { mo: "MO-1", dept: "ShotBlast", item: "CF", qty: 1, shift },
  ];
  h.prisma.handoverEntry.findMany.mockResolvedValue([...set("S9"), ...set("S11")]);
  const w48 = { planNo: 48, plan: { startDate: day("2026-11-24") } };
  const w49 = { planNo: 49, plan: { startDate: day("2026-12-01") } };
  h.prisma.planSchedule.findMany.mockResolvedValue([
    { ...w48, mo: "MO-1", item: "CF", ovenDate: day("2026-12-04"), qty: 3 },
    { ...w48, mo: "MO-1", item: "CF", ovenDate: day("2026-12-10"), qty: 3 }, // the newer plan pulled it in: not its day any more
    { ...w49, mo: "MO-1", item: "CF", ovenDate: day("2026-12-04"), qty: 2 },
    { ...w49, mo: "MO-1", item: "TC", ovenDate: day("2026-12-04"), qty: 2 },
    { ...w49, mo: "MO-1", item: "CF", ovenDate: day("2026-12-07"), qty: 4 },
  ]);
  h.closed.mockImplementation((mo: string, item: string) => (mo === "MO-1" ? 5 : item === "PNL" ? 1 : 0));
});

describe("getDailyReport", () => {
  it("gives each unit to the shift whose record completed it, the day's rows in the order they were recorded", async () => {
    // the night shift's rows typed after midnight come first; the day shift's core finishes their set
    h.prisma.handoverEntry.findMany.mockResolvedValue([
      ...["TC", "TN", "CB"].map((item) => ({ mo: "MO-1", dept: "Painting", item, qty: 1, shift: "S11" })),
      { mo: "MO-1", dept: "ShotBlast", item: "CF", qty: 1, shift: "S9" },
      { mo: "MO-1", dept: "Painting", item: "TC", qty: 1, shift: null }, // an older row: the day's total alone
    ]);
    const { rows } = await getDailyReport("2026-12-04");
    expect(rows.find((r) => r.mo === "MO-1")).toMatchObject({ made: 5, madeToday: 1, madeDay: 1, madeNight: 0 });
    expect(h.prisma.handoverEntry.findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
  });

  it("splits the panels' day by shift as well, an older row's units apart (No shift)", async () => {
    h.prisma.handoverEntry.findMany.mockResolvedValue([{ mo: "LV-1", dept: "Painting", item: "PNL", qty: 1, shift: "S11" }]);
    const { rows, summary } = await getDailyReport("2026-12-04");
    expect(rows.find((r) => r.mo === "LV-1")).toMatchObject({ line: "LV", made: 4, madeToday: 1, madeDay: 0, madeNight: 1, madeNoShift: 0 });
    h.prisma.handoverEntry.findMany.mockResolvedValue([{ mo: "LV-1", dept: "Painting", item: "PNL", qty: 1, shift: null }]);
    const older = await getDailyReport("2026-12-04");
    expect(older.rows.find((r) => r.mo === "LV-1")).toMatchObject({ madeToday: 1, madeDay: 0, madeNight: 0, madeNoShift: 1 });
    expect(summary.madeNight).toBe(1);
  });

  it("reads both lines: made on the day, the newest plan's units due, FG and status", async () => {
    const { rows } = await getDailyReport("2026-12-04");
    const tr = rows.find((r) => r.mo === "MO-1")!;
    expect(tr).toMatchObject({ line: "TR", so: "S00908", made: 6, madeToday: 2, madeDay: 1, madeNight: 1, plannedToday: 2, lastPlanDay: "2026-12-07", fg: 5, remaining: 5, status: "In Progress", achievementPct: 60 });
    const lv = rows.find((r) => r.mo === "LV-1")!;
    // its monthly plan ended with units still to make
    expect(lv).toMatchObject({ line: "LV", product: "Panel", made: 3, madeToday: 0, madeDay: 0, madeNight: 0, lastPlanDay: "2026-11-30", fg: 1, remaining: 3, status: "Delayed" });
  });

  it("reads the newest plan by its start day: a new year's week 1 after week 52", async () => {
    h.prisma.planSchedule.findMany.mockResolvedValue([
      { planNo: 52, plan: { startDate: day("2026-12-22") }, mo: "MO-1", item: "CF", ovenDate: day("2027-01-02"), qty: 9 },
      { planNo: 1, plan: { startDate: day("2026-12-29") }, mo: "MO-1", item: "CF", ovenDate: day("2027-01-02"), qty: 1 },
    ]);
    const { rows } = await getDailyReport("2027-01-02");
    expect(rows.find((r) => r.mo === "MO-1")).toMatchObject({ plannedToday: 1, lastPlanDay: "2027-01-02" });
  });

  it("lists an order open on a past day though closed since, and not one made after it", async () => {
    h.orders.TR = [
      { ...(h.orders.TR[0] as object), status: "closed", closedAt: day("2026-12-10") },
      { ...(h.orders.TR[0] as object), mo: "MO-NEW", createdAt: day("2026-12-08") },
    ];
    const { rows } = await getDailyReport("2026-12-04");
    expect(rows.map((r) => r.mo)).toContain("MO-1");
    expect(rows.map((r) => r.mo)).not.toContain("MO-NEW");
  });

  it("leaves out a closed order the day did not move", async () => {
    h.orders.LV = [{ ...(h.orders.LV[0] as object), status: "closed" }];
    const { rows } = await getDailyReport("2026-12-04");
    expect(rows.map((r) => r.mo)).toEqual(["MO-1"]);
  });
});

describe("getDailyReport from the tracking engine", () => {
  it("takes the engine's made and delays, the app's FG and hold", async () => {
    h.closed = vi.fn(() => 0);
    h.engine = [
      { line: "TR", mo: "MO-1", soi: "S00908-1", product: "14005E13M11", fgCode: null, orderQty: 10, made: 6, madeToday: 2, madeDay: 1, madeNight: 1, plannedToday: 3, lastPlanDay: "2026-12-01", delayed: true },
      { line: "LV", mo: "NOT-IN-REGISTRY", soi: null, product: "P", fgCode: null, orderQty: 5, made: 5, madeToday: 0, madeDay: 0, madeNight: 0, plannedToday: null, lastPlanDay: null, delayed: false },
    ];
    const r = await getDailyReport("2026-12-04");
    expect(h.prisma.handoverEntry.findMany).not.toHaveBeenCalled();
    expect(r.rows.find((x) => x.mo === "MO-1")).toMatchObject({ made: 6, madeToday: 2, status: "Delayed", fg: 0, onHold: false });
    expect(r.rows.find((x) => x.mo === "NOT-IN-REGISTRY")).toMatchObject({ status: "In Progress", fg: 0 });
    expect(r.summary).toMatchObject({ madeToday: 2, madeDay: 1, madeNight: 1, delayed: 1 });
  });
});

describe("the report workbook", () => {
  it("has the summary and one sheet per line, with the page's totals", async () => {
    const { workbookBytes } = await import("@/lib/excel/workbook");
    const { reportSheets } = await import("@/lib/domain/dailyReport");
    const ExcelJS = (await import("exceljs")).default;
    const report = await getDailyReport("2026-12-04");
    const file = await workbookBytes(reportSheets(report, "2026-12-04"));
    expect(file.ok).toBe(true);
    if (!file.ok) return;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.data.buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Transformers", "LV"]);
    const values = wb.getWorksheet("Summary")!.getSheetValues().flat().filter((v) => typeof v === "number");
    expect(values).toContain(report.summary.madeToday);
    expect(wb.getWorksheet("Transformers")!.actualRowCount).toBeGreaterThan(report.rows.filter((r) => r.line === "TR").length);
  });
});
