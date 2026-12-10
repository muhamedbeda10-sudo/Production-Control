import { describe, expect, it } from "vitest";
import { isMoNumber, moShort, normMo, typedMo } from "./mo";

describe("an MO (#287: one normalisation)", () => {
  it("normalises as the plans keep it", () => {
    expect(normMo(" pf01/mo/45280 ")).toBe("PF01/MO/45280");
    expect(normMo(null)).toBe("");
    expect(normMo(45280)).toBe("45280");
  });
  it("gives a short typed MO its plan prefix", () => {
    expect(typedMo("45280")).toBe("PF01/MO/45280");
    expect(typedMo("16637-001", "SF01")).toBe("SF01/MO/16637-001");
    expect(typedMo("sf01/mo/16637")).toBe("SF01/MO/16637");
  });
  it("knows the ERP's shape and the short number", () => {
    expect(isMoNumber("PF01/MO/45280")).toBe(true);
    expect(isMoNumber("45280")).toBe(false);
    expect(moShort("PF01/MO/35280")).toBe("35280");
    expect(moShort("no-slash")).toBe("no-slash");
  });
});
