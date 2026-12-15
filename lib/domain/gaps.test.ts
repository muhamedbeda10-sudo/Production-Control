import { describe, expect, it } from "vitest";
import { gapTabOf, gapsHref, isTemporaryMap } from "./gaps";

describe("Gaps tab (#714)", () => {
  it("a kept gap row is a temporary map by its issue's start", () => {
    expect(isTemporaryMap("Temporary parts map (Claude 14-12): copied from 71049E11M11")).toBe(true);
    expect(isTemporaryMap("  temporary PARTS map x")).toBe(true);
    expect(isTemporaryMap("No part list found")).toBe(false);
  });
  it("opens on Parts maps; links carry the line only there", () => {
    expect(gapTabOf(null)).toBe("maps");
    expect(gapTabOf("library")).toBe("maps"); // the library sub-tab left with its cut parts (#848)
    expect(gapsHref("maps", "LV")).toBe("/admin/library?table=gaps&gap=maps&line=LV");
    expect(gapsHref("temporary", "LV")).toBe("/admin/library?table=gaps&gap=temporary");
  });
});
