import { describe, expect, it } from "vitest";
import { workDrawing } from "@/components/pages/PartSign";

describe("the drawing of a machine or a station", () => {
  it.each([
    ["Bodor 1 (B4-09)", "Cutting", "", "laser"], ["GF", "Laser / punch", "", "laser"], ["Blanking", "Laser / punch", "", "punch"], ["Punch 4 (SMB doors)", "Cutting", "", "punch"],
    ["B5-24", "Cutting", "", "press"], ["MB Press", "Cutting", "", "press"], ["Fin machine", "Cutting", "", "fins"], ["", "", "Punching LV/MB", "punch"], ["", "", "Laser Cutting TX", "laser"], ["", "", "Stud Welding", "welding"],
  ])("%s in %s, %s is a %s", (name, centre, stage, drawn) => expect(workDrawing(name, centre, stage)).toBe(drawn));
  it("has none for what is no machine", () => expect(workDrawing("", "", "Material Handler TX")).toBeNull());
});
