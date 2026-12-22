import { describe, expect, it } from "vitest";
import { PLAN_PARTS, componentName, componentWords } from "./componentName";
import { LVP, MBP } from "@/lib/tracking/engine/layout";

describe("one name for a component (#1254)", () => {
  it("names every part key the engine's MB and LV plans have", () => {
    expect(Object.keys(PLAN_PARTS).sort()).toEqual([...MBP, ...LVP].sort());
  });
  it("reads a key by its name and leaves any other name as it is", () => {
    expect(["BODY", "M. D.", "ENCLOSURE", "Core", "SM box", "Box assy", "", "constructor"].map(componentName))
      .toEqual(["Box assy", "Main doors", "Case", "Core", "SM box", "Box assy", "", "constructor"]);
  });
  it("names the keys inside a line of words, never part of another word", () => {
    expect(componentWords("Cutting: BODY 0/1 · M. D. 2/6 | Painting: Glass 1/2")).toBe("Cutting: Box assy 0/1 · Main doors 2/6 | Painting: Door glass holder 1/2");
    expect(componentWords("DMB01/MO/2: BOTT at Bending")).toBe("DMB01/MO/2: Bottom cover assy at Bending");
    expect(componentWords("Bending is not on the route of BODY #13")).toBe("Bending is not on the route of Box assy #13");
    expect(componentWords("BODY · whole")).toBe("Box assy · whole");
    expect(componentWords("GLASS  ·  MB  ·  Bending")).toBe("Door glass holder  ·  MB  ·  Bending");
    expect(componentWords("SM BODY plate · Glass-1")).toBe("SM BODY plate · Glass-1");
  });
});
