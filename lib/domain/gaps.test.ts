import { describe, expect, it } from "vitest";
import { gapTabOf, gapsHref } from "./gaps";

describe("Gaps tab (#714)", () => {
  it("opens on Parts maps; links carry the line only there", () => {
    expect(gapTabOf(null)).toBe("maps");
    expect(gapTabOf("library")).toBe("maps"); // the library sub-tab left with its cut parts (#848)
    expect(gapsHref("maps", "LV")).toBe("/admin/library?table=gaps&gap=maps&line=LV");
    expect(gapsHref("temporary", "LV")).toBe("/admin/library?table=gaps&gap=temporary");
  });
});
