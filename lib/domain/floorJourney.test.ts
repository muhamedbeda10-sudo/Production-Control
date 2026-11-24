import { describe, expect, it } from "vitest";
import { ITEMS } from "./constants";
import { FLOOR_PLAN, type FloorLvOrder } from "./floor3d";
import { journeyRoutes, journeysSeen, lvJourney, trJourney } from "./floorJourney";
import type { LvState } from "./lv";
import type { TrPeekRow } from "./trackerPeek";

const tr = (items: Partial<Record<(typeof ITEMS)[number], Partial<TrPeekRow["items"]["TN"]>>>, required = 10): TrPeekRow => ({
  mo: "MO-1", bom: "B-1", soi: null, customer: null, urgent: false, priority: false, complete: 0, remaining: required, achievement: 0, status: "open", months: [],
  hold: { onHold: false } as TrPeekRow["hold"], required,
  items: Object.fromEntries(ITEMS.map((it) => [it, { cut: 0, weld: 0, shp: 0, paint: 0, delivered: 0, osp: 0, excluded: false, eligible: it !== "AR" && it !== "MB", ...items[it] }])) as TrPeekRow["items"],
});
const state = (s: Partial<LvState>): LvState => ({ required: 20, punch: 0, bend: 0, paint: 0, delivered: 0, ...s });
const lv = (over: Partial<FloorLvOrder> = {}): FloorLvOrder => ({ mo: "LV-1", bom: "LV", soi: null, product: "USS", colorRal: null, status: "open", urgent: false, onHold: false, mbKind: null, state: state({}), parts: null, ...over });
const row = (j: ReturnType<typeof trJourney>, part: string) => j.parts.find((p) => p.part === part)!;

describe("trJourney", () => {
  const j = trJourney(tr({ TN: { cut: 10, weld: 7, shp: 4, paint: 3, delivered: 1 }, TC: { excluded: true }, CF: { cut: 8, weld: 8, shp: 6, delivered: 2 } }), "2026-11-24");
  it("takes each component the order takes through the tracker's stages, as the tracker counts them", () => {
    expect(j.line).toBe("TR");
    expect(j.dueISO).toBe("2026-11-24");
    expect(j.stages).toEqual([{ key: "Cut", label: "Fabrication" }, { key: "Welding", label: "Welding" }, { key: "ShotBlast", label: "Shot Blast" }, { key: "Painting", label: "Painting" }, { key: "Delivered", label: "Delivered" }]);
    expect(j.parts.map((p) => p.part)).toEqual(["Core Frame", "Tank", "Cable Box"]);
    expect(row(j, "Tank")).toEqual({ part: "Tank", required: 10, cells: [10, 7, 4, 3, 1] });
  });
  it("leaves a stage a component does not pass empty: the core frame is never painted", () => {
    expect(row(j, "Core Frame").cells).toEqual([8, 8, 6, null, 2]);
  });
  it("counts a component for the pieces made here: what is bought in is not on its way", () => {
    const out = trJourney(tr({ TN: { cut: 6, osp: 4 }, CB: { osp: 10 } }), null);
    expect(out.parts.map((p) => [p.part, p.required])).toEqual([["Core Frame", 10], ["Top Cover", 10], ["Tank", 6], ["Cable Box", 0]]);
  });
});

describe("lvJourney", () => {
  it("takes a panel whole through punching, bending and painting", () => {
    expect(lvJourney(lv({ state: state({ punch: 12, bend: 9, paint: 4, delivered: 1 }) }), null)).toEqual({
      line: "LV", dueISO: null,
      stages: [{ key: "Punching", label: "Fabrication" }, { key: "Bending", label: "Bending" }, { key: "Painting", label: "Painting" }, { key: "Delivered", label: "Delivered" }],
      parts: [{ part: "Panel", required: 20, cells: [12, 9, 4, 1] }],
    });
  });
  it("takes a box made part by part a part at a time — the press a stage only its pressed parts pass", () => {
    const j = lvJourney(lv({ mbKind: "D", parts: [{ part: "BOX", item: "MB-BOX", state: state({ required: 10, punched: 8, punch: 6, bend: 2 }) }, { part: "DOOR", item: "MB-DOOR", state: state({ required: 10, punch: 5 }) }] }), null);
    expect(j.stages.map((s) => s.label)).toEqual(["Fabrication", "Pressing", "Bending", "Painting", "Delivered"]);
    expect(j.parts.map((p) => [p.part, p.required, p.cells])).toEqual([["DM Box assy", 10, [8, 6, 2, 0, 0]], ["Main doors", 10, [5, null, 0, 0, 0]]]);
  });
  it("counts a part a box takes several of in pieces at every stage, its delivery too", () => {
    const [hinge] = lvJourney(lv({ mbKind: "D", parts: [{ part: "HNG", item: "MB-HNG", state: state({ required: 30, punch: 30, bend: 30, paint: 30, delivered: 5 }) }] }), null).parts;
    expect([hinge.required, hinge.cells]).toEqual([30, [30, 30, 30, 15]]);
  });
});

describe("journeysSeen", () => {
  const journeys = { "TR|MO-1": trJourney(tr({ TN: { cut: 3, delivered: 1 } }), null), "LV|LV-1": lvJourney(lv(), null) };
  /** Whether each order's journey still shows its Delivered stage. */
  const delivered = (seen: ReturnType<typeof journeysSeen>) => Object.fromEntries(Object.entries(seen).map(([k, j]) => [k, j.stages.at(-1)!.key === "Delivered"]));

  it("shows every journey whole to an account that sees both Plan Trackers", () => {
    expect(journeysSeen(journeys, new Set())).toEqual(journeys);
  });
  it("shows none of a line whose Plan Tracker is hidden", () => {
    expect(Object.keys(journeysSeen(journeys, new Set(["tracker"])))).toEqual(["LV|LV-1"]);
    expect(Object.keys(journeysSeen(journeys, new Set(["tracker.lv"])))).toEqual(["TR|MO-1"]);
  });
  it("leaves the Delivered stage out where that column is switched off, a line by its own switch", () => {
    expect(delivered(journeysSeen(journeys, new Set(["tracker.dlvd-col"])))).toEqual({ "TR|MO-1": false, "LV|LV-1": true });
    // the panels' sheet has no Delivered column to switch off: their Delivered stays
    expect(delivered(journeysSeen(journeys, new Set(["tracker.lv-dlvd-col"])))).toEqual({ "TR|MO-1": true, "LV|LV-1": true });
    // the stages before it stay as they were, and each part's figures with them
    const seen = journeysSeen(journeys, new Set(["tracker.dlvd-col"]))["TR|MO-1"];
    expect(seen.stages.map((s) => s.label)).toEqual(["Fabrication", "Welding", "Shot Blast", "Painting"]);
    expect(row(seen, "Tank").cells).toEqual([3, 0, 0, 0]);
  });
});

describe("journeyRoutes", () => {
  it("are the lanes the order's pieces on the floor take next — none of an order on hold", () => {
    const way = (routes: number[]) => routes.map((i) => `${FLOOR_PLAN.routes[i].from}>${FLOOR_PLAN.routes[i].to}`);
    const lots = [{ zone: "Cut", next: "Welding", onHold: false }, { zone: "ShotBlast", next: "Painting", onHold: false }, { zone: "Painting", next: "Dispatch", onHold: false }] as const;
    expect(way(journeyRoutes(FLOOR_PLAN.routes, lots))).toEqual(["Cut>Welding", "ShotBlast>Painting", "Painting>Dispatch"]);
    expect(journeyRoutes(FLOOR_PLAN.routes, lots.map((l) => ({ ...l, onHold: true })))).toEqual([]);
    expect(journeyRoutes(FLOOR_PLAN.routes, [])).toEqual([]);
  });
});
