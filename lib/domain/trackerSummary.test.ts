import { describe, it, expect } from "vitest";
import { filterMasterTracker, openFirst, showsCloseoutColumns, trackerItemStats, trackerStagesOf } from "./trackerSummary";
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
