import { describe, it, expect } from "vitest";
import { filterLvTracker, filterMasterTracker, lvDoneAt, noPartsMapRows, lvWeldStats, lvStagesOf, masterDoneAt, openFirst, showsCloseoutColumns, trackerItemStats, trackerStagesOf } from "./trackerSummary";
import { trackerStagesFor } from "./constants";
import { TRANSFORMERS } from "@/evals/planning/fixtures";

describe("openFirst", () => {
  const sheet = [{ id: 1, status: "open" }, { id: 2, status: "closed" }, { id: 3, status: "open" }, { id: 4, status: "closed" }];
  it("sends the open orders and counts the closed ones", () => {
    expect(openFirst(sheet, false)).toEqual({ rows: [sheet[0], sheet[2]], hasClosed: false, closedTotal: 2 });
  });
  it("sends every order, in its order, when the closed ones are asked for", () => {
    expect(openFirst(sheet, true)).toEqual({ rows: sheet, hasClosed: true, closedTotal: 2 });
  });
  it("handles an empty sheet", () => {
    expect(openFirst([], false)).toEqual({ rows: [], hasClosed: false, closedTotal: 0 });
  });
});

describe("filterMasterTracker status", () => {
  const mos = (status?: string) => filterMasterTracker(TRANSFORMERS, { status }).map((r) => r.mo);
  it("reads open orders when no status is picked, as the screen opens", () => {
    expect(mos()).toEqual(["MO-A", "MO-C", "MO-E"]);
    expect(mos("open")).toEqual(mos());
  });
  it("reads every order on all, the closed ones on closed, held ones on hold", () => {
    expect(mos("all")).toEqual(["MO-A", "MO-B", "MO-C", "MO-E"]);
    expect(mos("closed")).toEqual(["MO-B"]);
    expect(mos("hold")).toEqual(["MO-C"]);
  });
});

describe("the ERP pick of the Dept filter", () => {
  it("shows the Close-out columns with nothing picked", () => {
    expect(showsCloseoutColumns(true, false, false)).toBe(true);
  });
  it("hides them once only departments are picked, and shows them when Close-out is picked too", () => {
    expect(showsCloseoutColumns(true, true, false)).toBe(false);
    expect(showsCloseoutColumns(true, true, true)).toBe(true);
  });
  it("never shows them for whom the column is switched off", () => {
    expect(showsCloseoutColumns(false, false, false)).toBe(false);
    expect(showsCloseoutColumns(false, true, true)).toBe(false);
  });
});

describe("shot blast — a stage of its own", () => {
  it("orders the picked departments down the pipeline, shot blast before painting", () => {
    expect(trackerStagesOf("Delivered,Painting,ShotBlast,Cut")).toEqual(["Cut", "ShotBlast", "Painting", "Delivered"]);
  });
  it("gives the core frame no painting column and every other part both", () => {
    expect(trackerStagesFor("CF")).toEqual(["Cut", "Welding", "ShotBlast", "Delivered"]);
    expect(trackerStagesFor("TN")).toEqual(["Cut", "Welding", "ShotBlast", "Painting", "Delivered"]);
  });
  it("counts shot blast on every part, and owes no painting of the core", () => {
    const cell = (over: Record<string, number>) => ({ eligible: true, excluded: false, osp: 0, cut: 0, weld: 0, paint: 0, shp: 0, delivered: 0, ...over });
    const na = { eligible: false, excluded: false, osp: 0, cut: 0, weld: 0, paint: 0, shp: 0, delivered: 0 };
    const row = { required: 10, items: { CF: cell({ shp: 10 }), TC: cell({ shp: 6, paint: 2 }), TN: na, CB: na, AR: na, MB: na } };
    const shb = trackerItemStats([row] as never, "ShotBlast");
    expect(shb.find((s) => s.it === "CF")).toMatchObject({ done: 10, need: 10, doneWord: "shot blasted" });
    expect(shb.find((s) => s.it === "TC")).toMatchObject({ done: 6, need: 10, doneWord: "shot blasted" });
    const paint = trackerItemStats([row] as never, "Painting");
    expect(paint.find((s) => s.it === "CF")).toMatchObject({ need: 0, pct: null });
    expect(paint.find((s) => s.it === "TC")).toMatchObject({ done: 2, need: 10, doneWord: "painted" });
  });
});

describe("masterDoneAt — Hide finished on the Plan Tracker", () => {
  const cell = (over: Record<string, number | boolean> = {}) => ({ eligible: true, excluded: false, osp: 0, cut: 0, weld: 0, paint: 0, shp: 0, delivered: 0, ...over });
  const na = cell({ eligible: false });
  const order = (items: Partial<Record<"CF" | "TC" | "TN" | "CB" | "AR" | "MB", ReturnType<typeof cell>>>, required = 10) =>
    ({ required, items: { CF: na, TC: na, TN: na, CB: na, AR: na, MB: na, ...items } }) as never;

  it("is done at a picked stage once every component it needs is through it in full", () => {
    const r = order({ TN: cell({ cut: 10, weld: 4 }), TC: cell({ cut: 10 }) });
    expect(masterDoneAt(r, ["Cut"])).toBe(true);
    expect(masterDoneAt(r, ["Welding"])).toBe(false);
    // several picked: done at every one of them
    expect(masterDoneAt(r, ["Cut", "Welding"])).toBe(false);
    expect(masterDoneAt(order({ TN: cell({ cut: 10 }), TC: cell({ cut: 9 }) }), ["Cut"])).toBe(false);
  });

  it("counts the in-house share only, asks no painting of the core, and skips a component not needed", () => {
    expect(masterDoneAt(order({ TN: cell({ cut: 6, osp: 4 }) }), ["Cut"])).toBe(true);
    expect(masterDoneAt(order({ CF: cell({ shp: 10 }), TN: cell({ paint: 10 }) }), ["Painting"])).toBe(true);
    expect(masterDoneAt(order({ TN: cell({ cut: 10 }), CB: cell({ excluded: true }) }), ["Cut"])).toBe(true);
  });

  it("with nothing picked, is done once each component is finished — painted, the core shot blasted", () => {
    expect(masterDoneAt(order({ CF: cell({ shp: 10 }), TN: cell({ paint: 10 }) }), [])).toBe(true);
    expect(masterDoneAt(order({ CF: cell({ shp: 9 }), TN: cell({ paint: 10 }) }), [])).toBe(false);
  });

  it("never hides an order with no quantity or nothing to make", () => {
    expect(masterDoneAt(order({ TN: cell({ cut: 5 }) }, 0), ["Cut"])).toBe(false);
    expect(masterDoneAt(order({}), ["Cut"])).toBe(false);
  });
});

describe("masterDoneAt — Delivered picked", () => {
  it("hides an order only once every component it needs is delivered in full", () => {
    const cell = (over: Record<string, number> = {}) => ({ eligible: true, excluded: false, osp: 0, cut: 10, weld: 10, paint: 10, shp: 10, delivered: 0, ...over });
    const na = { ...cell(), eligible: false };
    const row = (tn: number, cf: number) => ({ required: 10, items: { CF: cell({ paint: 0, delivered: cf }), TN: cell({ delivered: tn }), TC: na, CB: na, AR: na, MB: na } }) as never;
    expect(masterDoneAt(row(10, 10), ["Delivered"])).toBe(true);
    expect(masterDoneAt(row(10, 9), ["Delivered"])).toBe(false);
  });
});

describe("the LV tracker's Dept filter and Hide finished", () => {
  const st = (o: Partial<{ required: number; punch: number; bend: number; paint: number }>) => ({ required: 10, punch: 0, bend: 0, paint: 0, delivered: 0, ...o });
  it("reads the picked stages in the order a panel passes them", () => {
    expect(lvStagesOf("Painting,Punching,Welding")).toEqual(["Punching", "Painting"]);
    expect(lvStagesOf("")).toEqual([]);
  });
  it("is done at every picked stage in full — painting when none is picked — and never with no quantity", () => {
    expect(lvDoneAt(st({ punch: 10, bend: 4 }), ["Punching"])).toBe(true);
    expect(lvDoneAt(st({ punch: 10, bend: 4 }), ["Punching", "Bending"])).toBe(false);
    expect(lvDoneAt(st({ punch: 10, bend: 10, paint: 9 }), [])).toBe(false);
    expect(lvDoneAt(st({ punch: 10, bend: 10, paint: 10 }), [])).toBe(true);
    expect(lvDoneAt(st({ required: 0 }), ["Punching"])).toBe(false);
  });
});

describe("the Week filter — both lines", () => {
  const weeks: Record<string, string | null> = { "MO-A": "WEEK 1-3", "MO-C": "WEEK 4", "MO-E": null };
  const trs = TRANSFORMERS.map((r) => ({ ...r, planWeek: weeks[r.mo] ?? null }));
  it("transformers: a week takes its own orders and a range covering it; none the orders with no week", () => {
    expect(filterMasterTracker(trs, { week: "WEEK 2" }).map((r) => r.mo)).toEqual(["MO-A"]);
    expect(filterMasterTracker(trs, { week: "WEEK 4" }).map((r) => r.mo)).toEqual(["MO-C"]);
    expect(filterMasterTracker(trs, { week: "none" }).map((r) => r.mo)).toEqual(["MO-E"]);
    expect(filterMasterTracker(trs, {}).map((r) => r.mo)).toEqual(["MO-A", "MO-C", "MO-E"]);
  });
  it("LV panels: the same reading", () => {
    const lv = (mo: string, planWeek: string | null) => ({
      mo, bom: "B", soi: null, customer: null, status: "open", urgent: false, months: [], hold: { onHold: false }, complete: 0, remaining: 1,
      product: "USS", family: "", fgCode: null, secItem: null, planWeek, state: { required: 1, punch: 0, bend: 0, paint: 0, delivered: 0 },
    });
    const rows = [lv("L1", "WEEK 3"), lv("L2", "DEC"), lv("L3", null)];
    expect(filterLvTracker(rows, { week: "WEEK 3" }).map((r) => r.mo)).toEqual(["L1"]);
    expect(filterLvTracker(rows, { week: "DEC" }).map((r) => r.mo)).toEqual(["L2"]);
    expect(filterLvTracker(rows, { week: "none" }).map((r) => r.mo)).toEqual(["L3"]);
  });
});

describe("lvWeldStats — the LV sheet's Weld card", () => {
  const lv = (mo: string, required: number, weld: number | undefined, avgWeld?: number) => ({
    mo, bom: "B", soi: null, customer: null, status: "open", urgent: false, months: [], hold: { onHold: false }, complete: 0, remaining: required,
    product: "MB", family: "MB", fgCode: null, secItem: null, state: { required, punch: 0, bend: 0, paint: 0, delivered: 0, ...(weld === undefined ? {} : { weld }) },
    ...(avgWeld === undefined ? {} : { avg: { required, punch: 0, bend: 0, paint: 0, delivered: 0, weld: avgWeld } }),
  });
  it("counts only the orders whose plan has a Weld cell, capped at what each requires", () => {
    expect(lvWeldStats([lv("A", 10, 4), lv("B", 5, undefined), lv("C", 6, 9)])).toEqual({ need: 16, done: 10 });
  });
  it("reads a box's parts' average where it has one, as the Weld column does", () => {
    expect(lvWeldStats([lv("A", 10, 2, 7)])).toEqual({ need: 10, done: 7 });
  });
  it("is null when no order shown welds: no card", () => {
    expect(lvWeldStats([lv("A", 10, undefined)])).toBeNull();
    expect(lvWeldStats([])).toBeNull();
  });
});

describe("noPartsMapRows (#403)", () => {
  it("keeps the orders whose BoM has no Parts Map, matched trimmed and in any case", () => {
    const rows = [{ bom: "14005E19M16" }, { bom: " 14002e13m13 " }, { bom: "14010E1M1" }];
    expect(noPartsMapRows(rows, new Set(["14002e13m13", "14005e19m16"]))).toEqual([rows[0], rows[1]]);
    expect(noPartsMapRows(rows, new Set())).toEqual([]);
  });
});
