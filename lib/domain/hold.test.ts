import { describe, expect, it } from "vitest";
import { holdRefusal } from "./hold";

describe("nothing is recorded on an order on hold", () => {
  it("refuses it in one sentence, the same everywhere", () => {
    expect(holdRefusal("SF01/MO/12")).toBe("SF01/MO/12 is on hold — release it in Orders first.");
  });
});
