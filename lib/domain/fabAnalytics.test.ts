import { describe, expect, it } from "vitest";
import { densityOf, sheetAreaM2, sheetKg } from "./fabAnalytics";

describe("sheet geometry", () => {
  it("reads the plant's sheet sizes and weighs one", () => {
    expect(sheetAreaM2("1220*2440")).toBeCloseTo(2.9768, 4);
    expect(sheetAreaM2("1500 x 3000")).toBeCloseTo(4.5, 4);
    expect(sheetAreaM2("odd")).toBeNull();
    // 1220×2440 at 5 mm of steel
    expect(sheetKg("1220*2440", 5, "HR Sheet")!).toBeCloseTo(116.8, 1);
    expect(sheetKg("odd", 5, "HR Sheet")).toBeNull();
  });

  it("weighs aluminium and stainless as themselves, anything else as steel", () => {
    expect(densityOf("Aluminium")).toBe(2700);
    expect(densityOf("stainless steel")).toBe(8000);
    expect(densityOf("HR Sheet")).toBe(7850);
    expect(densityOf("something nobody typed before")).toBe(7850);
  });
});

