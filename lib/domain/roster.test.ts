import { describe, expect, it } from "vitest";
import { ROSTER_SECTIONS, parseRosterFilter, rosterDepts } from "./roster";

describe("roster filter", () => {
  it("reads the URL: a line, a section, else everyone", () => {
    expect(parseRosterFilter("line:LV")).toBe("line:LV");
    expect(parseRosterFilter("Fins")).toBe("Fins");
    expect(parseRosterFilter("nonsense")).toBe("");
    // leak testing keeps no shift log, and there is no quality section, so they are not a roster filter
    expect(parseRosterFilter("LeakTest")).toBe("");
    expect(parseRosterFilter("Quality")).toBe("");
    // nor does the panels' welding, which left the app with its stage
    expect(parseRosterFilter("WeldingLV")).toBe("");
    expect(parseRosterFilter(undefined)).toBe("");
  });
  it("selects the departments the filter covers", () => {
    expect(rosterDepts("")).toEqual(["Cut", "Welding", "ShotBlast", "Painting", "Punching", "Bending", "PaintingLV"]);
    expect(rosterDepts("line:LV")).toEqual(["Punching", "Bending", "PaintingLV"]);
    expect(rosterDepts("Fins")).toEqual(["Cut"]);
    expect(rosterDepts("ShotBlast")).toEqual(["ShotBlast"]);
  });
  it("offers only the sections whose department keeps a shift log", () => {
    const codes = ROSTER_SECTIONS.map((s) => s.code as string);
    expect(codes).toContain("Fins");
    expect(codes).toContain("PaintingLV");
    expect(codes).not.toContain("LeakTest");
    expect(codes).not.toContain("Quality");
    expect(codes).not.toContain("WeldingLV");
  });
});
