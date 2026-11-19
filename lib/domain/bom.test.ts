import { describe, it, expect } from "vitest";
import { groupKey } from "./bom";

describe("groupKey", () => {
  it("merges same base + same M number regardless of E number", () => {
    expect(groupKey("12011E13M12")).toBe("12011|M12");
    expect(groupKey("12011E14M12")).toBe("12011|M12");
    expect(groupKey("12011E16M12")).toBe("12011|M12");
  });

  it("separates different base numbers", () => {
    expect(groupKey("64016E11M11")).toBe("64016|M11");
    expect(groupKey("64015E11M11")).toBe("64015|M11");
    expect(groupKey("64016E11M11")).not.toBe(groupKey("64015E11M11"));
  });

  it("separates different M numbers", () => {
    expect(groupKey("12011E13M12")).not.toBe(groupKey("12011E13M13"));
  });

  it("returns the code unchanged when it does not match the E/M pattern", () => {
    expect(groupKey("SAD091203L00X00")).toBe("SAD091203L00X00");
  });
});

