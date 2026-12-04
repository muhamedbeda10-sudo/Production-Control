import { describe, it, expect, vi, beforeEach } from "vitest";

// The daily report's gathering (lib/server/dailyReport.ts): each order's units
// made by the day and the day before, its weekly plan's day and last day, and
// what reached Finished Goods — both lines.

const h = vi.hoisted(() => ({
  prisma: { handoverEntry: { groupBy: vi.fn() }, planSchedule: { findMany: vi.fn() } },
  orders: { TR: [] as unknown[], LV: [] as unknown[] },
  closed: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/loads", () => ({ loadMasterOrdersOf: vi.fn(async (line: "TR" | "LV") => h.orders[line]) }));
vi.mock("@/lib/server/closeoutClosings", () => ({ closedOf: vi.fn(async () => h.closed) }));

import { getDailyReport } from "@/lib/server/dailyReport";

const base = { createdAt: new Date("2026-01-01"), closedAt: null, autoClosedAt: null, soi: "S00908-1", fgCode: null, status: "open", holdAt: null, excludedItems: null, includedItems: null, kva: "1000", rating: null, ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, ospEncloser: 0, family: "", product: null, mbKind: null, months: "", source: null };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

beforeEach(() => {
  vi.clearAllMocks();
  h.orders.TR = [{ ...base, mo: "MO-1", bom: "14005E13M11", planQty: 10, line: "TR" }];
  h.orders.LV = [{ ...base, mo: "LV-1", bom: "P1", product: "Panel", planQty: 4, line: "LV", months: "November 2026", soi: null }];
  // painting / shot blast up to the day (lt day+1) and up to the day before (lt day)
  h.prisma.handoverEntry.groupBy.mockImplementation(async ({ where }: { where: { date: { lt: Date } } }) => {
    const upToDay = where.date.lt.getTime() === day("2026-12-05").getTime();
    const tr = (n: number) => ["TC", "TN", "CB"].map((item) => ({ mo: "MO-1", dept: "Painting", item, _sum: { qty: n } })).concat({ mo: "MO-1", dept: "ShotBlast", item: "CF", _sum: { qty: n } });
    return [...tr(upToDay ? 6 : 4), { mo: "LV-1", dept: "Painting", item: "PNL", _sum: { qty: upToDay ? 3 : 3 } }];
  });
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
  it("reads both lines: made on the day, the newest plan's units due, FG and status", async () => {
    const { rows } = await getDailyReport("2026-12-04");
    const tr = rows.find((r) => r.mo === "MO-1")!;
    expect(tr).toMatchObject({ line: "TR", so: "S00908", made: 6, madeToday: 2, plannedToday: 2, lastPlanDay: "2026-12-07", fg: 5, remaining: 5, status: "In Progress", achievementPct: 60 });
    const lv = rows.find((r) => r.mo === "LV-1")!;
    // its monthly plan ended with units still to make
    expect(lv).toMatchObject({ line: "LV", product: "Panel", made: 3, madeToday: 0, lastPlanDay: "2026-11-30", fg: 1, remaining: 3, status: "Delayed" });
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
