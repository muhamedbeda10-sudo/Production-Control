import { describe, expect, it } from "vitest";
import { AI_GUIDE_NAMES, isGuideName } from "./aiGuides";

describe("the assistant's guides", () => {
  it("are every part but core", () => {
    expect(AI_GUIDE_NAMES).toEqual(["planning", "floor", "records"]);
    expect(isGuideName("core")).toBe(false);
    expect(isGuideName("floor")).toBe(true);
    expect(isGuideName(undefined)).toBe(false);
  });
});
