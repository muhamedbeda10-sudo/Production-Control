import { describe, expect, it } from "vitest";
import { groupHoldWords, holdRefusal } from "./hold";

describe("nothing is recorded on an order on hold", () => {
  it("refuses it in one sentence, the same everywhere", () => {
    expect(holdRefusal("SF01/MO/12")).toBe("SF01/MO/12 is on hold — release it on the Plan Tracker first.");
  });

  it("tells a merged row's cells how many of its orders take no part", () => {
    expect(groupHoldWords(0, 3)).toBe("");
    expect(groupHoldWords(1, 3)).toBe("1 on hold takes no part");
    expect(groupHoldWords(2, 3)).toBe("2 on hold take no part");
    expect(groupHoldWords(3, 3)).toBe("every MO is on hold: nothing is recorded on them until one is released");
  });
});
