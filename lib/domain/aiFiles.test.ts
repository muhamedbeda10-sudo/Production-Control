import { describe, expect, it } from "vitest";
import { sheetNamesOf } from "./aiFiles";

describe("what is left of the assistant's files", () => {
  it("names sheets as Excel takes them, each one different", () => {
    expect(sheetNamesOf(["Plan", "plan", "a/b"])).toEqual(["Plan", "plan 2", "a b"]);
  });
});
