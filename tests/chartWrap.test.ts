import { describe, expect, it } from "vitest";
import { wrapWords } from "@/components/AiChartFrame";
describe("wrapWords", () => {
  it("breaks a long name at its spaces, at most 4 lines", () => {
    expect(wrapWords("BODY · 5 SM top & bottom width member · 402-07-MB-00004", 14)).toEqual(["BODY · 5 SM", "top & bottom", "width member ·", "402-07-MB-00004"]);
    expect(wrapWords("a b c d e f g h i j", 3, 2)).toEqual(["a b", "c …"]);
    expect(wrapWords("Core · whole", 20)).toEqual(["Core · whole"]);
  });
});
