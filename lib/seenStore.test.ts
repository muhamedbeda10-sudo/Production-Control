import { describe, expect, it } from "vitest";
import { pruneSeen, unseenKeys } from "./seenStore";

describe("unseenKeys / pruneSeen", () => {
  it("names the keys not seen yet, in their order", () => {
    expect(unseenKeys(["a", "b", "c"], new Set(["b"]))).toEqual(["a", "c"]);
  });
  it("keeps only the seen keys still live, once each", () => {
    expect(pruneSeen(["a", "b", "a", "z"], ["a", "b", "c"])).toEqual(["a", "b"]);
  });
});
