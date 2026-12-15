import { describe, expect, it } from "vitest";
import { filterWeeklyDays, owedOf, weeklyCellDone, weeklyCoverage, weeklyMetricOf, weeklyStagesFor, weeklyStagesOf, weeklyUnitStats, type WeeklyPlanCell, type WeeklyPlanDay, type WeeklyPlanRow } from "./weeklyPlanView";

const cell = (o: Partial<WeeklyPlanCell> = {}): WeeklyPlanCell => ({ req: 10, na: 0, osp: 0, over: 0, cut: 10, weld: 6, shb: 5, finish: 4, delivered: 0, mos: ["A"], ...o });
const row = (bom: string, items: WeeklyPlanRow["items"], o: Partial<WeeklyPlanRow> = {}): WeeklyPlanRow => ({ bom, soi: null, description: null, urgent: false, mos: [], req: 0, items, ...o });
const day = (iso: string, rows: WeeklyPlanRow[]): WeeklyPlanDay => ({ iso, label: iso, isToday: false, isPast: false, req: 0, covered: 0, items: ["TN", "CF"], rows });

describe("the weekly plan's stages", () => {
  it("are the picked ones in pipeline order, or every one", () => {
    expect(weeklyStagesOf("finish,cut")).toEqual(["cut", "finish"]);
    expect(weeklyStagesOf("")).toEqual(["cut", "weld", "shb", "finish", "delivered"]);
  });
  it("measure at the last stage in view when filtered, else at finishing", () => {
    expect(weeklyMetricOf(["cut", "weld"], true)).toBe("weld");
    expect(weeklyMetricOf(["cut", "weld", "finish", "delivered"], false)).toBe("finish");
  });
  it("count as owed what is neither N/A nor promised twice", () => {
    expect(owedOf(cell({ na: 2, over: 3 }))).toBe(5);
    expect(weeklyCoverage(row("B", { TN: cell({ req: 4, finish: 4 }) }), "finish")).toBe(1);
    expect(weeklyCoverage(row("B", { TN: cell({ req: 2, na: 2 }) }), "finish")).toBeNull();
  });
});

describe("filterWeeklyDays", () => {
  const days = [
    day("2026-10-27", [row("B1", { TN: cell() }, { soi: "S-9" }), row("B2", { CF: cell({ finish: 10 }) })]),
    day("2026-10-28", [row("B3", { TN: cell({ finish: 10 }) })]),
  ];
  it("searches the project, its MOs, the SOI and the description, and drops a day left empty", () => {
    expect(filterWeeklyDays([day("2026-10-27", [row("B1", { TN: cell() }, { mos: ["SF01/MO/77"] }), row("B2", { TN: cell() })])], { q: "mo/77" }, "finish")[0].rows.map((r) => r.bom)).toEqual(["B1"]);
    const shown = filterWeeklyDays(days, { q: "s-9" }, "finish");
    expect(shown.map((d) => d.iso)).toEqual(["2026-10-27"]);
    expect(shown[0].rows.map((r) => r.bom)).toEqual(["B1"]);
    // a day's columns follow the rows that survived
    expect(shown[0].items).toEqual(["TN"]);
  });
  it("hides the rows the measured stage finished, and totals the day over what is left", () => {
    const shown = filterWeeklyDays(days, { hideDone: true }, "finish");
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ req: 10, covered: 4 });
    // measured at fabrication every row is finished, so none is left
    expect(filterWeeklyDays(days, { hideDone: true }, "cut")).toHaveLength(0);
  });
  it("hides, in a row left, the components the measured stage finished — cells, month and columns", () => {
    const left = { cut: 0, weld: 0, shb: 0, finish: 20, delivered: 30 };
    const mixed = [day("2026-10-27", [
      row("B1", { CF: cell({ finish: 10 }), TN: cell() }, { req: 20, month: { CF: { req: 30, left }, TN: { req: 30, left } } }),
      row("B2", { TN: cell({ finish: 9 }) }),
    ])];
    const [shown] = filterWeeklyDays(mixed, { hideDone: true }, "finish");
    expect(shown.rows.map((r) => Object.keys(r.items))).toEqual([["TN"], ["TN"]]);
    expect(shown.rows[0]).toMatchObject({ finished: ["CF"], req: 10, month: { TN: { req: 30 } } });
    expect(shown.rows[0].month).not.toHaveProperty("CF");
    // a row with nothing hidden is the plan's own
    expect(shown.rows[1]).toBe(mixed[0].rows[1]);
    // no row still owes the core, so its column goes, and the day totals what is left
    expect(shown.items).toEqual(["TN"]);
    expect(shown).toMatchObject({ req: 20, covered: 13 });
    // not hiding, the plan reads whole
    expect(filterWeeklyDays(mixed, {}, "finish")[0].rows[0]).toBe(mixed[0].rows[0]);
  });
  it("never counts a cell that owes nothing as finished, and still hides a row whose work is all done", () => {
    expect(weeklyCellDone(cell({ req: 2, na: 2, finish: 0 }), "finish")).toBe(false);
    expect(weeklyCellDone(cell({ req: 4, na: 1, finish: 3 }), "finish")).toBe(true);
    const days = [day("2026-10-27", [
      row("B1", { CF: cell({ finish: 10 }), TN: cell({ req: 2, na: 2, finish: 0 }) }),
      row("B2", { CF: cell({ req: 2, na: 2, finish: 0 }), TN: cell() }),
    ])];
    const [shown] = filterWeeklyDays(days, { hideDone: true }, "finish");
    expect(shown.rows.map((r) => r.bom)).toEqual(["B2"]);
    // the N/A promise stays on the sheet beside the work left
    expect(Object.keys(shown.rows[0].items)).toEqual(["CF", "TN"]);
  });
  it("hides a project's finished orders, and on the ones left its finished components and their own", () => {
    const order = (mo: string, items: WeeklyPlanRow["items"]) => ({ mo, urgent: false, req: 0, items });
    const days = [day("2026-10-27", [
      row("B1", { CF: cell({ req: 20, finish: 20 }), TN: cell({ req: 30, finish: 14 }) }, {
        mos: ["A", "B", "C"],
        orders: [
          // done: both its components
          order("A", { CF: cell({ finish: 10 }), TN: cell({ finish: 10 }) }),
          // its core is short on its own row — loose pieces filled the project's — and its tank is not done
          order("B", { CF: cell({ finish: 6 }), TN: cell({ finish: 4 }) }),
          // only the project's finished component is due from it
          order("C", { CF: cell({ finish: 4 }) }),
          order("D", { TN: cell({ finish: 0 }) }),
        ],
      }),
    ])];
    const [shown] = filterWeeklyDays(days, { hideDone: true }, "finish");
    const [r] = shown.rows;
    expect(r.finished).toEqual(["CF"]);
    expect(r.orders!.map((o) => [o.mo, Object.keys(o.items), o.finished])).toEqual([["B", ["TN"], ["CF"]], ["D", ["TN"], undefined]]);
    // nothing finished on it or on its orders: the plan's own row
    const open = [day("2026-10-27", [row("B1", { TN: cell() }, { orders: [order("A", { TN: cell() })] })])];
    expect(filterWeeklyDays(open, { hideDone: true }, "finish")[0].rows[0]).toBe(open[0].rows[0]);
    // every order done but pieces with no MO still owed: the project reads as a plain row
    const loose = [day("2026-10-27", [row("B1", { TN: cell({ req: 20, finish: 12 }) }, { orders: [order("A", { TN: cell({ finish: 10 }) })] })])];
    expect(filterWeeklyDays(loose, { hideDone: true }, "finish")[0].rows[0].orders).toBeUndefined();
  });
});

describe("the core frame's columns", () => {
  it("has no finishing column — its shot blast stands in when only finishing is in view", () => {
    const all = weeklyStagesOf("");
    expect(weeklyStagesFor("TN", all)).toEqual(all);
    expect(weeklyStagesFor("CF", all)).toEqual(["cut", "weld", "shb", "delivered"]);
    expect(weeklyStagesFor("CF", ["finish"])).toEqual(["shb"]);
    expect(weeklyStagesFor("CF", ["cut", "finish", "delivered"])).toEqual(["cut", "shb", "delivered"]);
    expect(weeklyStagesFor("CF", ["cut", "weld"])).toEqual(["cut", "weld"]);
  });
});

describe("weeklyUnitStats", () => {
  it("counts an order's promise as its largest component and its units short as its largest shortfall", () => {
    // CF 5 promised, 5 painted; TC 3 promised, 1 painted: 5 units, 2 short
    const d = day("2026-10-27", [row("B1", { CF: cell({ req: 5, finish: 5 }), TC: cell({ req: 3, finish: 1 }) })]);
    expect(weeklyUnitStats([d], "finish")).toEqual({ need: 5, done: 3 });
    expect(weeklyUnitStats([d], "cut")).toEqual({ need: 5, done: 5 });
  });
  it("counts each order of a project on its own, and leaves out N/A and twice-promised pieces", () => {
    const orders = [
      { mo: "A", urgent: false, req: 4, items: { TN: cell({ req: 4, finish: 4 }) } },
      { mo: "B", urgent: false, req: 6, items: { TN: cell({ req: 6, na: 1, over: 1, finish: 2 }) } },
    ];
    const d = day("2026-10-27", [row("B1", { TN: cell({ req: 10, finish: 6 }) }, { orders })]);
    expect(weeklyUnitStats([d], "finish")).toEqual({ need: 8, done: 6 });
  });
});
