import { beforeEach, describe, expect, it, vi } from "vitest";
import { sourceOf, type SourceId } from "@/lib/domain/reports/sources";

// The Orders and Plans pages' reads as rows (#1332): the loaders lay the pages' own feeds flat, and every sum over the
// rows is the page's. The feeds stand in here; `npm run trial:assistant -- --dry` holds them against a real copy.
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/server/perInputs", () => ({ oncePerInputs: (f: unknown) => f }));
const feeds = { workingOn: vi.fn(), finishedOrders: vi.fn(), monthPlans: vi.fn(), weekPlan: vi.fn(), plansOverview: vi.fn(), weekRealityOf: vi.fn(), followedOrders: vi.fn(), bomTrees: vi.fn(), dayTree: vi.fn(), outsideFeed: vi.fn() };
vi.mock("@/lib/server/ordersNow", () => ({ workingOn: (...a: unknown[]) => feeds.workingOn(...a), finishedOrders: (...a: unknown[]) => feeds.finishedOrders(...a) }));
vi.mock("@/lib/server/orderFollow", () => ({ followedOrders: (...a: unknown[]) => feeds.followedOrders(...a) }));
vi.mock("@/lib/server/bomTree", () => ({ bomTrees: (...a: unknown[]) => feeds.bomTrees(...a) }));
vi.mock("@/lib/server/dayTree", () => ({ dayTree: (...a: unknown[]) => feeds.dayTree(...a) }));
vi.mock("@/lib/server/todayPage", () => ({ outsideFeed: (...a: unknown[]) => feeds.outsideFeed(...a) }));
vi.mock("@/lib/server/planViews", () => ({ monthPlans: (...a: unknown[]) => feeds.monthPlans(...a), weekPlan: (...a: unknown[]) => feeds.weekPlan(...a) }));
vi.mock("@/lib/server/weekReality", () => ({ weekRealityOf: (...a: unknown[]) => feeds.weekRealityOf(...a) }));
vi.mock("@/lib/server/plansPage", () => ({ plansOverview: (...a: unknown[]) => feeds.plansOverview(...a) }));

const DAY = "2026-12-26";
const load = async (id: SourceId, shift: "full" | "night" = "full") => {
  const { loadSource } = await import("@/lib/server/reports/sources");
  const rows = await loadSource(id, { day: DAY, from: DAY, to: DAY, shift, month: null, now: new Date(`${DAY}T09:00:00Z`) });
  // the rows hold what the catalogue says, no more and no less
  for (const r of rows) expect(Object.keys(r).sort(), id).toEqual(sourceOf(id)!.columns.map((c) => c.id).sort());
  return rows;
};
beforeEach(() => { for (const f of Object.values(feeds)) f.mockReset().mockResolvedValue(null); feeds.bomTrees.mockResolvedValue([]); feeds.outsideFeed.mockResolvedValue([]); });

describe("#1332: what is worked on, what finished, how the plans stand", () => {
  it("nothing recorded is no row", async () => {
    for (const id of ["workedOrders", "orderWork", "finishedOrders", "orderFollow", "monthPlans", "planChanges", "weekPlan", "bomTree", "dayTree", "looseParts"] as const) expect(await load(id)).toEqual([]);
  });

  it("a row an order, and a row for each machine on it; the pieces on no order keep a row and why", async () => {
    const order = (mo: string, line: string, work: object[], pieces: number) => ({ key: mo, mo, bom: "B1", soi: "S1", customer: "C", line, type: "100 kVA", due: "2026-12-20", daysLate: 6, left: 3, required: 5, urgent: true, work, pieces, made: 2, next: "Welding", holds: "" });
    feeds.workingOn.mockResolvedValue({ day: DAY, rows: [order("1-1", "TR", [{ stage: "Cutting", machine: "Bodor 1", pieces: 30 }, { stage: "Welding", machine: "", pieces: 12 }], 42)], off: [{ line: "MB", why: "waiting", pieces: 9 }] });
    const orders = await load("workedOrders", "night"), work = await load("orderWork");
    expect(feeds.workingOn.mock.calls[0]).toEqual([DAY, ["TR", "LV", "MB"], "night"]);
    expect(orders).toMatchObject([{ mo: "1-1", pieces: 42, made: 2, planned: 5, left: 3, daysLate: 6, urgent: "yes", next: "Welding", holds: null }]);
    expect(work).toMatchObject([{ mo: "1-1", machine: "Bodor 1", pieces: 30, noOrder: "" }, { mo: "1-1", machine: null, stage: "Welding", pieces: 12 }, { line: "MB", mo: null, pieces: 9, noOrder: "wait for another part of their unit" }]);
  });

  it("what moved on the orders (#1362): a yes for each thing that is so, and nothing for what is not", async () => {
    const row = (x: object) => ({ line: "LV", mo: "5", bom: "", soi: "S", customer: "", type: "USS", pieces: 0, stages: [], finished: false, left: 2, due: "2026-12-29", daysLate: null, lateOn: null, next: "Bending", holds: "", lastPaper: null, stopped: false, ...x });
    feeds.followedOrders.mockResolvedValue({ from: DAY, to: DAY, rows: [row({ pieces: 7, stages: ["Cutting", "Bending"], lateOn: "2026-12-31" }), row({ mo: "6", stopped: true, lastPaper: "2026-12-20" })] });
    expect(await load("orderFollow")).toMatchObject([
      { mo: "5", worked: "yes", stages: "Cutting, Bending", willBeLate: "yes", lateOn: "2026-12-31", stopped: "", finished: "" },
      { mo: "6", worked: "", stages: null, stopped: "yes", willBeLate: "", lastPaper: "2026-12-20" },
    ]);
  });

  it("a BoM's tree, a row a part, and a component whose map has no parts keeps a row that says so", async () => {
    const part = { no: 1, name: "Wall (temporary)", per: 4, need: 40, cells: [{ stage: "Cut", done: 26, plan: 40 }], at: "Cut", short: 2, fault: null };
    feeds.bomTrees.mockResolvedValue([{ line: "TR", bom: "B1", ordered: 10, components: [{ name: "Tank", counted: true, holds: "Cut", left: 6, fault: null, parts: [part, { ...part, no: 7, name: "", per: null, need: 0, cells: [], at: null, short: 0, fault: { kind: "offMap", says: "", pieces: 5, rows: 1 } }] }, { name: "Core", counted: false, holds: null, left: 0, parts: [], fault: { kind: "noLines", says: "", pieces: 3, rows: 2 } }] }]);
    expect(await load("bomTree")).toMatchObject([
      { bom: "B1", component: "Tank", holds: "Cutting", unitsLeft: 6, partsNo: 1, part: "Wall", perUnit: 4, needed: 40, made: 26, stage: "Cutting", short: 2, check: "" },
      { partsNo: 7, part: null, made: null, stage: null, short: null, check: "Part 7 is not on the map: 5 pieces on 1 paper row" },
      { component: "Core", unitsLeft: null, partsNo: null, check: "The map has no parts of it: 3 pieces on 2 paper rows are in no unit" },
    ]);
  });

  it("the day by BoM, and the loose pieces with the nearest place", async () => {
    feeds.dayTree.mockResolvedValue({ boms: [{ line: "MB", bom: "P", components: [{ name: "Case", went: { outside: 2 }, lacks: [{ no: "3", name: "Top plate" }], stages: [{ stage: "Cutting", pieces: 8, units: 0, step: true }, { stage: "Welding", pieces: 2, units: 2, step: false }] }] }] });
    expect(await load("dayTree", "night")).toMatchObject([{ bom: "P", stage: "Cutting", pieces: 8, units: null, noOrder: 2, waitsFor: "#3 Top plate" }, { stage: "Welding", units: 2 }]);
    expect(feeds.dayTree.mock.calls[0]).toEqual([DAY, { shift: "night" }]);
    const loose = { day: DAY, shift: "Night", line: "TR", kind: "beyond", unit: "A", what: "Tank", stage: "Welding", n: 3, whole: true, fits: [{ bom: "B", left: 9, alike: 5, of: 5, drawings: false, code: "" }] };
    feeds.outsideFeed.mockResolvedValue([loose, { ...loose, shift: "Day" }, { ...loose, kind: "rework" }, { ...loose, whole: false, fits: [] }]);
    expect(await load("looseParts", "night")).toMatchObject([{ bom: "A", pieces: 3, whole: "yes", goesTo: "B", goesNeed: 9, why: "5 of 5 parts alike, check the size" }, { whole: "", goesTo: null, why: null }]);
  });

  it("which finished, and a day that is only known to be that one or before", async () => {
    const row = (mo: string, kind: string, madeOn: string | null, handedOn: string | null) => ({ key: mo, mo, bom: "", soi: "", customer: "", line: "TR", type: "", months: ["November 2026", "December 2026"], units: 4, due: null, kind, here: kind === "here" ? 1 : 0, madeOn, handedOn, closing: "none" });
    feeds.finishedOrders.mockResolvedValue({ day: DAY, first: "2026-12-03", mtrTo: null, rows: [row("1", "here", "2026-12-24", null), row("2", "handed", "2026-12-03", "2026-12-05"), row("3", "made", null, null)] });
    expect(await load("finishedOrders")).toMatchObject([
      { mo: "1", kind: "Made, Area 2 to take", here: 1, madeOn: "2026-12-24", madeOrBefore: "", months: "November 2026, December 2026", closing: "Not logged" },
      { mo: "2", kind: "Handed over", handedOn: "2026-12-05", madeOrBefore: "yes", handedOrBefore: "" }, { mo: "3", kind: "Made", madeOn: null, madeOrBefore: "" },
    ]);
  });

  it("the plan of the month in work has its pace, an older one none; each change is a row of its day", async () => {
    const plan = (month: string, x: object) => ({ key: month, line: "TR", month, file: "f.xlsx", came: "2026-12-09", typed: null, orders: 3, planned: 10, made: 4, left: 6, late: 1, added: 1, changed: 0, cancelled: 1, fromSheet: 1, later: 0, days: [], ...x });
    feeds.monthPlans.mockResolvedValue([
      plan("December 2026", { days: [{ day: "2026-12-09", file: "f.xlsx", moves: [{ kind: "added", mo: "7", units: 5, words: "", reason: "" }] }, { day: "2026-12-18", file: null, moves: [{ kind: "cancelled", mo: "8", units: 2, words: "Was 2", reason: "customer", fields: ["Quantity"], was: 2 }] }] }),
      plan("November 2026", { left: 2 }),
    ]);
    feeds.plansOverview.mockResolvedValue({ roads: [{ line: "TR", month: "December 2026", planned: 10, done: 4, left: 6, workDays: 4, state: "short", pace: 1.2, needs: 1.5, end: 8.8 }] });
    expect(await load("monthPlans")).toMatchObject([
      { month: "December 2026", inWork: "yes", planned: 10, made: 4, left: 6, state: "Will not finish at this pace", pace: 1.2, end: 9 },
      { month: "November 2026", inWork: "", left: 2, state: null, pace: null, end: null },
    ]);
    expect(await load("planChanges")).toMatchObject([{ mo: "7", day: "2026-12-09", change: "added", units: 5, what: null, from: "file" }, { mo: "8", change: "cancelled", what: "Was 2", fields: "Quantity", was: 2, from: "typed", reason: "customer" }]);
  });

  it("the week by day, order and component adds up to what the page says of it", async () => {
    const cell = (req: number, finish: number) => ({ req, finish, na: 0, osp: 0, over: 0, cut: req, weld: 0, shb: 0, delivered: 0, mos: [] });
    const row = (mos: string[], items: object, orders?: object[]) => ({ bom: "B", soi: "S", description: null, urgent: false, mos, req: 0, items, orders });
    feeds.weekPlan.mockResolvedValue({ orders: { "3": { required: 6, left: 6, soi: "S3" } }, plan: { planNo: 52, req: 30, covered: 13, days: [
      { iso: "2026-12-20-balance", isPast: true, rows: [row(["1"], { CF: cell(4, 4) })] },
      { iso: "2026-12-24", isPast: true, rows: [row(["2", "3"], { TN: cell(16, 9) }, [{ mo: "2", items: { TN: cell(10, 9) } }, { mo: "3", items: { TN: cell(6, 0) } }])] },
      { iso: "2026-12-27", isPast: false, rows: [row(["4"], { TN: cell(10, 0) })] },
    ] } });
    feeds.weekRealityOf.mockResolvedValue({ rows: {
      "2026-12-24|B|2": { items: { TN: { left: 1, fits: 1, step: "Painting", finish: "2026-12-28" } } }, "2026-12-24|B|3": { items: { TN: { left: 6, fits: null, step: "Welding", finish: null } } },
      "2026-12-27|B": { items: { TN: { left: 10, fits: 4, step: "Welding", finish: "2027-01-02" } } },
    } });
    const rows = await load("weekPlan"), sum = (k: string) => rows.reduce((s, r) => s + Number(r[k]), 0);
    expect([sum("asked"), sum("finished"), sum("left")]).toEqual([30, 13, 17]);
    expect(rows).toMatchObject([{ mo: "1", day: null, carried: "yes", passed: "", component: "Core" }, { mo: "2", day: "2026-12-24", passed: "yes", left: 1 }, { mo: "3", soi: "S3", left: 6 }, { mo: "4", passed: "" }]);
    expect(rows.map((r) => [r.likely, r.fits])).toEqual([[null, null], ["2026-12-28", 1], [null, null], ["2027-01-02", 4]]);
  });
});
