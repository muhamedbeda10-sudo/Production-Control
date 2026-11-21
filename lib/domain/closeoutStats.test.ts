import { describe, it, expect } from "vitest";
import { productSeries } from "./closeoutStats";

describe("productSeries", () => {
  it("folds the sheet's product names however typed, keeps any other product by name, Other only for none", () => {
    expect(productSeries("Tank")).toBe("Tank");
    expect(productSeries(" top  cover ")).toBe("Top Cover");
    expect(productSeries("CB")).toBe("Cable Box");
    expect(productSeries("enclosure")).toBe("Encloser");
    expect(productSeries("Arrester")).toBe("Arrester Bracket");
    expect(productSeries("arrester bracket")).toBe("Arrester Bracket");
    expect(productSeries("Arrestor Bracket")).toBe("Arrester Bracket");
    expect(productSeries("AR")).toBe("Arrester Bracket");
    expect(productSeries("Radiator")).toBe("Radiator");
    expect(productSeries("radiator ")).toBe("Radiator");
    expect(productSeries("RADIATOR")).toBe("Radiator");
    expect(productSeries("oil  pump")).toBe("Oil Pump");
    expect(productSeries("HV Bushing")).toBe("HV Bushing");
    expect(productSeries(null)).toBe("Other");
    expect(productSeries("  ")).toBe("Other");
  });
});

