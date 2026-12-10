import { describe, it, expect } from "vitest";
import { qualifiesAR, qualifiesMB, itemApplies, stageItemError, SHEET_ITEMS } from "./constants";

describe("qualifiesAR — Arrester Bracket rule (KVA 100–300 inclusive)", () => {
  it("accepts the inclusive 100–300 range", () => {
    expect(qualifiesAR("100")).toBe(true);
    expect(qualifiesAR("200")).toBe(true);
    expect(qualifiesAR("300")).toBe(true);
    expect(qualifiesAR("150 KVA")).toBe(true); // leading number is read
  });
  it("rejects values outside the range", () => {
    expect(qualifiesAR("99")).toBe(false);
    expect(qualifiesAR("301")).toBe(false);
    expect(qualifiesAR("1000")).toBe(false);
    expect(qualifiesAR("3000kva")).toBe(false);
  });
  it("rejects empty / non-numeric", () => {
    expect(qualifiesAR(null)).toBe(false);
    expect(qualifiesAR("")).toBe(false);
    expect(qualifiesAR("N/A")).toBe(false);
  });
});

describe("qualifiesMB — Mono Box rule (two+ voltages after the first /)", () => {
  it("matches two numbers on the secondary side", () => {
    expect(qualifiesMB("13.8/0.4|0.23")).toBe(true); // 0.4 and 0.23
    expect(qualifiesMB("13.8/400-230")).toBe(true); // 400 and 230
    expect(qualifiesMB("13.8/0.4/0.23")).toBe(true);
  });
  it("rejects a single voltage after the /", () => {
    expect(qualifiesMB("13.8/0.4")).toBe(false);
    expect(qualifiesMB("13.8/11")).toBe(false);
  });
  it("rejects strings without a / or empty", () => {
    expect(qualifiesMB("13.8")).toBe(false);
    expect(qualifiesMB(null)).toBe(false);
    expect(qualifiesMB("")).toBe(false);
  });
});

describe("itemApplies", () => {
  const both = { kva: "200", rating: "13.8/0.4|0.23" };
  const neither = { kva: "50", rating: "13.8/0.4" };
  it("keeps the four base components on every order", () => {
    for (const it of SHEET_ITEMS) {
      expect(itemApplies(it, both)).toBe(true);
      expect(itemApplies(it, neither)).toBe(true);
    }
  });
  it("gates AR/MB on the KVA / rating rules", () => {
    expect(itemApplies("AR", both)).toBe(true);
    expect(itemApplies("MB", both)).toBe(true);
    expect(itemApplies("AR", neither)).toBe(false);
    expect(itemApplies("MB", neither)).toBe(false);
  });
});

describe("stageItemError", () => {
  it("shot blasts every component and paints all but the core frame", () => {
    expect(stageItemError("ShotBlast", "TN")).toBeNull();
    expect(stageItemError("ShotBlast", "AR")).toBeNull();
    expect(stageItemError("Painting", "CF")).toBe("CF is shot blasted, not painted — record it on the SHB cell.");
    expect(stageItemError("ShotBlast", "CF")).toBeNull();
    expect(stageItemError("Painting", "TN")).toBeNull();
    expect(stageItemError("Cut", "CF")).toBeNull();
    expect(stageItemError("Welding", "CF")).toBeNull();
  });
  it("takes a Delivered row typed by hand, for a transformer and a panel alike", () => {
    for (const it of ["CF", "TC", "TN", "CB", "AR", "MB", "PNL", "DOOR"]) expect(stageItemError("Delivered", it)).toBeNull();
  });
});
