import { describe, expect, it } from "vitest";
import { cleanFileName, sheetNamesOf } from "./aiFiles";

describe("what is left of the assistant's files", () => {
  it("keeps a file's name without its path or control characters", () => {
    expect(cleanFileName("C:\\Users\\a\\plan\u0001 Oct.xlsx")).toBe("plan Oct.xlsx");
    expect(cleanFileName("")).toBe("file");
  });
  it("names sheets as Excel takes them, each one different", () => {
    expect(sheetNamesOf(["Plan", "plan", "a/b"])).toEqual(["Plan", "plan 2", "a b"]);
  });
});
