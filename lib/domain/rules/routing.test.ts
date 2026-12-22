import { describe, expect, it } from "vitest";
import { DEFAULT_ROUTING, RECORD_STAGES, routingOf } from "./routing";

const R = routingOf(DEFAULT_ROUTING);
const TXP = ["Core", "Top Cover", "Tank", "Cable Box", "Mono Box", "Arrester Bracket", "Fins", "Mono Frame", "Drain Valve"];
const MBP = ["BODY", "M. D.", "IN. D. T", "IN. D. B", "BOTT", "HNG COV", "Glass", "Aluminum"];
const LVP = ["ENCLOSURE", "SKID BASE"];
const PLAN_STAGES = ["Cutting", "Bending", "Welding", "Painting", "Delivery"];

// the engine's constants before #762, which the seed must answer alike (no figure moves)
const oldFinish = (p: string) => (p === "Core" || p === "Fins" ? "Welding" : p === "Mono Frame" || p === "Drain Valve" ? "" : "Painting");
const oldNoStage = (tab: string, p: string, s: string) => tab === "MB" && (p === "Glass" || p === "Aluminum") && s === "Welding";
const oldPressed = (p: string) => p === "BODY" || p === "BOTT";
// the component x stage rows the plans hold (the live Calc rows, 14-12): the seed must keep every one
const CALC: [string, string, string[]][] = [
  ...TXP.filter((p) => !["Fins", "Mono Frame", "Drain Valve"].includes(p)).map((p): [string, string, string[]] => ["TX", p, PLAN_STAGES]),
  ["TX", "Fins", ["Welding"]], ["TX", "Mono Frame", ["Delivery"]], ["TX", "Drain Valve", ["Delivery"]],
  ...MBP.map((p): [string, string, string[]] => ["MB", p, PLAN_STAGES]),
  ...["USS", "PSS"].flatMap((l) => LVP.map((p): [string, string, string[]] => [l, p, PLAN_STAGES])),
];

describe("ADR 0097: routing seed = the engine's rules before #762", () => {
  it("finishes each transformer component where it did", () => {
    for (const p of [...TXP, "Not a component"]) expect(R.finishOf("TX", p)).toBe(oldFinish(p));
  });
  it("leaves out only the stages it did, on every plan row", () => {
    for (const [line, p, stages] of CALC) for (const s of stages) expect(R.noStage(line, p, s)).toBe(oldNoStage(line, p, s));
    expect(R.noStage("MB", "Glass", "Welding")).toBe(true);
    expect(R.noStage("MB", "Unknown part", "Welding")).toBe(false);
  });
  it("presses the meter box's BODY and BOTT only", () => {
    for (const p of [...MBP, "Unknown"]) expect(R.pressed("MB", p)).toBe(oldPressed(p));
    expect(R.pressed("TX", "Core")).toBe(false);
  });
  it("names only stages a paper records", () => {
    for (const s of DEFAULT_ROUTING) expect(RECORD_STAGES).toContain(s.stage);
  });
});

describe("offRoute", () => {
  const row = (o: Partial<Parameters<typeof R.offRoute>[0]>) => R.offRoute({ line: "MB", component: "BODY", partNos: [], stage: "Cutting", machine: "", ...o });
  it("reads a part's own step first", () => {
    expect(row({ partNos: [1], machine: "Blanking" })).toBeNull();
    expect(row({ partNos: [1], machine: "GF" })).toMatch(/GF is not a Cutting machine of BODY #1/);
    expect(row({ partNos: [5], stage: "Bending", machine: "B5-19" })).toBeNull();
  });
  it("falls back to the component's step and its plan stage", () => {
    expect(row({ partNos: [5], stage: "Assembly Welding" })).toBeNull();
    expect(row({ stage: "Bending", machine: "MB Press" })).toBeNull(); // a box's Bending is its Pressing
    expect(row({ component: "Glass", stage: "Welding" })).toMatch(/not on the route of Glass/);
  });
  it("knows a machine by its name or its asset code", () => {
    for (const m of ["Bodor 1 (B4-09)", "Bodor 1", "B4-09", "b4-10", "B4-09 / B4-10"]) expect(R.offRoute({ line: "TX", component: "Tank", partNos: [], stage: "Cutting", machine: m })).toBeNull();
    expect(R.offRoute({ line: "TX", component: "Tank", partNos: [], stage: "Cutting", machine: "B4-05" })).toMatch(/B4-05 is not a Cutting machine/);
  });
  it("takes a part's stages before welding from its own steps only", () => {
    expect(row({ component: "IN. D. T", partNos: [2], stage: "Bending", machine: "B5-22" })).toMatch(/not on the route of IN\. D\. T #2/);
    expect(row({ partNos: [13], stage: "Bending", machine: "B5-19" })).toMatch(/not on the route of BODY #13/);
    expect(row({ partNos: [13], stage: "Grinding" })).toBeNull();
  });
  it("checks each machine a paper writes, and none when blank", () => {
    expect(row({ component: "IN. D. T", stage: "Bending", machine: "B5-23 / B5-22" })).toBeNull();
    expect(row({ component: "IN. D. T", stage: "Bending", machine: "B5-23 / B5-19" })).toMatch(/B5-19|B5-23/);
    expect(row({ component: "IN. D. T", stage: "Bending", machine: "" })).toBeNull();
  });
  it("reads TR as TX, LV as either panel, and leaves a part with no route alone", () => {
    expect(R.offRoute({ line: "TR", component: "Core", partNos: [], stage: "Cutting", machine: "Punch 1" })).toMatch(/not a Cutting machine of Core/);
    expect(R.offRoute({ line: "LV", component: "ENCLOSURE", partNos: [], stage: "Cutting", machine: "Punch 2" })).toBeNull();
    expect(R.offRoute({ line: "TR", component: "Arrester rod (RAAD)", partNos: [], stage: "Bending", machine: "B5-99" })).toBeNull();
  });
});

describe("ADR 0116, 0128: a component's welding closes at the step marked from the row's day, else the last on its route", () => {
  const rec = (p: string, s: string, line = "MB", day = "2026-12-20") => R.recorded(line, p, s, day);
  it("closes the main door's welding at its stud bolts up to 20-12, a plain Welding (the summary) read as its grinding", () => {
    expect(rec("M. D.", "Stud Welding")).toEqual({ stage: "Welding", step: false });
    expect(rec("M. D.", "Grinding")).toEqual({ stage: "Grinding", step: true });
    expect(rec("M. D.", "Welding")).toEqual({ stage: "Grinding", step: true });
  });
  it("closes the main door's welding at its grinding from 21-12, its stud bolts a step", () => {
    for (const day of ["2026-12-21", "2027-01-05"]) {
      expect(rec("M. D.", "Grinding", "MB", day)).toEqual({ stage: "Welding", step: false });
      expect(rec("M. D.", "Welding", "MB", day)).toEqual({ stage: "Welding", step: false });
      expect(rec("M. D.", "Stud Welding", "MB", day)).toEqual({ stage: "Stud Welding", step: true });
    }
  });
  it("closes every other part's at Grinding, as before", () => {
    for (const p of ["BODY", "BOTT", "IN. D. T", "IN. D. B", "HNG COV", "Unknown"]) {
      expect(rec(p, "Grinding")).toEqual({ stage: "Welding", step: false });
      expect(rec(p, "Welding")).toEqual({ stage: "Welding", step: false });
      expect(rec(p, "Stud Welding")).toEqual({ stage: "Stud Welding", step: true });
    }
    expect(rec("Tank", "Welding", "TX")).toEqual({ stage: "Welding", step: false });
    expect(rec("BODY", "Pressing")).toEqual({ stage: "Bending", step: false });
  });
});
