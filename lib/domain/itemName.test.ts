import { describe, expect, it } from "vitest";
import { itemName } from "./itemName";

describe("an item by its name (#1441)", () => {
  it("writes out the product a meter box's plan names", () => {
    expect(["DMB GI V2.3", "DMB", "SMB", "CT MB", "Tripple MB ", "Modular MB"].map((p) => itemName("MB", p, "FG-1"))).toEqual(["Double meter box", "Double meter box", "Single meter box", "CT meter box", "Triple meter box", "Modular meter box"]);
  });
  it("names a panel by its type, and a product it does not know as the plan writes it", () => {
    expect([itemName("LV", "USS", "FG-1"), itemName("LV", "pss", "FG-1"), itemName("LV", "FDP", "FG-1"), itemName("MB", "Remote MB", "FG-1")]).toEqual(["USS panel", "PSS panel", "FDP", "Remote MB"]);
  });
  it("keeps a transformer's BoM, and the code where no product is known", () => {
    expect([itemName("TR", "1000 kVA", "12006E19M15"), itemName("MB", null, "FG-1"), itemName("LV", " ", "FG-2")]).toEqual(["12006E19M15", "FG-1", "FG-2"]);
  });
});
