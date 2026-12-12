import { describe, expect, it } from "vitest";
import {
  PLANT_CENTERS, PLANT_DEPTS, deptMoveRefusal, isPlantCenter, machineRefusal, normalizePlantCode, parseCrew, parsePlantLines, placeLabel,
  plantLinesLabel, readHandlingMin, readPlanCode, readSpeedPct, readThickness, serializePlantLines, thicknessRefusal,
} from "./plant";
import { machineWorkCentre } from "./shifts";

describe("plant codes", () => {
  it("trims and upper-cases a code, refusing anything else", () => {
    expect(normalizePlantCode("  b4-10 ")).toBe("B4-10");
    expect(normalizePlantCode("hall_2")).toBe("HALL_2");
    expect(normalizePlantCode("")).toBe("");
    expect(normalizePlantCode("two words")).toBe("");
    expect(normalizePlantCode("-B4")).toBe("");
    expect(normalizePlantCode("A".repeat(21))).toBe("");
  });

  it("reads a plan code: blank is none, a bad one is null", () => {
    expect(readPlanCode("")).toBe("");
    expect(readPlanCode(" bod1 ")).toBe("BOD1");
    expect(readPlanCode("BOD 1")).toBeNull();
  });
});

describe("lines", () => {
  it("keeps the known lines in the app's order", () => {
    expect(parsePlantLines("LV, TR, XX")).toEqual(["TR", "LV"]);
    expect(serializePlantLines(["LV", "TR", "LV", "nope"])).toBe("TR,LV");
    expect(serializePlantLines([])).toBe("");
    expect(plantLinesLabel("TR,LV")).toBe("Both shops");
    expect(plantLinesLabel("LV")).toBe("LV panels & meter boxes");
  });
});

describe("thickness", () => {
  it("reads mm, blank as null, nonsense as NaN", () => {
    expect(readThickness("")).toBeNull();
    expect(readThickness("1,5")).toBe(1.5);
    expect(readThickness("16")).toBe(16);
    expect(readThickness("0")).toBeNaN();
    expect(readThickness("abc")).toBeNaN();
    expect(readThickness("101")).toBeNaN();
  });

  it("refuses a range upside down or not a number", () => {
    expect(thicknessRefusal(1, 16)).toBeNull();
    expect(thicknessRefusal(null, 16)).toBeNull();
    expect(thicknessRefusal(5, 3)).toMatch(/cannot be more/);
    expect(thicknessRefusal(NaN, 3)).toMatch(/number of mm/);
  });
});

describe("cutting speed setting (#493, ADR 0057)", () => {
  it("reads a percentage, blank as null (= 100), nonsense as NaN", () => {
    expect(readSpeedPct("")).toBeNull();
    expect(readSpeedPct("35")).toBe(35);
    expect(readSpeedPct(" 35 % ")).toBe(35);
    expect(readSpeedPct("37,5")).toBe(37.5);
    expect(readSpeedPct("120")).toBe(120);
    expect(readSpeedPct("0")).toBeNaN();
    expect(readSpeedPct("0.04")).toBeNaN();
    expect(readSpeedPct("201")).toBeNaN();
    expect(readSpeedPct("fast")).toBeNaN();
  });
});

describe("handling time per sheet (#526, ADR 0068)", () => {
  it("reads minutes, blank as null (= none), nonsense as NaN", () => {
    expect(readHandlingMin("")).toBeNull();
    expect(readHandlingMin("6.5")).toBe(6.5);
    expect(readHandlingMin("7,25")).toBe(7.3);
    expect(readHandlingMin("0")).toBeNaN();
    expect(readHandlingMin("121")).toBeNaN();
    expect(readHandlingMin("slow")).toBeNaN();
  });
});

describe("machine checks", () => {
  const ok = { code: "B4-10", name: "Bodor 3K watt", planCode: "BOD1", thkMinMm: 1, thkMaxMm: 16, cutSpeedPct: 35, handlingMinPerSheet: null, lines: "TR,LV" };
  it("passes a whole machine and names what is missing", () => {
    expect(machineRefusal(ok)).toBeNull();
    expect(machineRefusal({ ...ok, planCode: "" })).toBeNull();
    expect(machineRefusal({ ...ok, code: "" })).toMatch(/code/);
    expect(machineRefusal({ ...ok, name: " " })).toMatch(/name/);
    expect(machineRefusal({ ...ok, planCode: null })).toMatch(/plan code/);
    expect(machineRefusal({ ...ok, lines: "" })).toMatch(/line/);
    expect(machineRefusal({ ...ok, thkMinMm: 20 })).toMatch(/thinnest/i);
    expect(machineRefusal({ ...ok, cutSpeedPct: null })).toBeNull();
    expect(machineRefusal({ ...ok, cutSpeedPct: NaN })).toMatch(/cutting speed/i);
    expect(machineRefusal({ ...ok, handlingMinPerSheet: 6 })).toBeNull();
    expect(machineRefusal({ ...ok, handlingMinPerSheet: NaN })).toMatch(/handling/i);
  });

  it("keeps a machine with records in its department", () => {
    expect(deptMoveRefusal("Cut", "Cut", 50)).toBeNull();
    expect(deptMoveRefusal("Cut", "Painting", 0)).toBeNull();
    expect(deptMoveRefusal("Cut", "Painting", 3)).toMatch(/3 record\(s\) in Fabrication/);
  });
});

describe("work centres", () => {
  it("offers each department only the kinds of work the app counts", () => {
    expect(isPlantCenter("Cut", "Cutting")).toBe(true);
    expect(isPlantCenter("Cut", "Line")).toBe(false);
    expect(isPlantCenter("Painting", "Line")).toBe(true);
  });

  it("every kind of work counts where the shift log's stops count it", () => {
    for (const dept of PLANT_DEPTS) for (const center of PLANT_CENTERS[dept]) expect(machineWorkCentre(dept, center)).not.toBeNull();
  });

  it("names a place", () => {
    expect(placeLabel("ATC plant", "Laser & punch cutting")).toBe("ATC plant · Laser & punch cutting");
    expect(placeLabel(null, null)).toBe("Not placed");
  });
});

describe("crew", () => {
  it("reads the crew, one row a worker, main if any row says so", () => {
    expect(parseCrew('[{"workerId":3},{"workerId":3,"main":true},{"workerId":5,"main":false}]')).toEqual([
      { workerId: 3, main: true },
      { workerId: 5, main: false },
    ]);
    expect(parseCrew("")).toEqual([]);
  });

  it("refuses what is not a crew", () => {
    expect(parseCrew("{")).toBeNull();
    expect(parseCrew('{"workerId":1}')).toBeNull();
    expect(parseCrew('[{"workerId":"x"}]')).toBeNull();
    expect(parseCrew('[{"workerId":0}]')).toBeNull();
  });
});
