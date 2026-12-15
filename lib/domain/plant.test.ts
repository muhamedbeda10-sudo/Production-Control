import { describe, expect, it } from "vitest";
import {
  PLANT_CENTERS, PLANT_DEPTS, deptMoveRefusal, isPlantCenter, machineRefusal, normalizePlantCode, parsePlantLines, placeLabel,
  plantLinesLabel, serializePlantLines,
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

describe("machine checks", () => {
  const ok = { code: "B4-10", name: "Bodor 3K watt", lines: "TR,LV" };
  it("passes a whole machine and names what is missing", () => {
    expect(machineRefusal(ok)).toBeNull();
    expect(machineRefusal({ ...ok, code: "" })).toMatch(/code/);
    expect(machineRefusal({ ...ok, name: " " })).toMatch(/name/);
    expect(machineRefusal({ ...ok, lines: "" })).toMatch(/line/);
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
