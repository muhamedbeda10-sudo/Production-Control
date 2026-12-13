import { describe, expect, it } from "vitest";
import { oneLine } from "./text";

describe("oneLine", () => {
  it("drops control characters and runs of space, and cuts long text", () => {
    expect(oneLine("  a\tb\n\n c \u0007 ")).toBe("a b c");
    expect(oneLine("abcdefghij", 5)).toBe("abcd…");
  });
});
