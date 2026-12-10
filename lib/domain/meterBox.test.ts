import { describe, expect, it } from "vitest";
import { LV_ITEM } from "./lv";
import { LV_ITEMS, MB_PARTS, MB_PART_ITEM, lvItemLabel, mbKindOfProduct, mbPartName, partPerBox, partPerBoxTag, partPerBoxWords, madeOfLabel } from "./meterBox";

describe("which orders are made part by part", () => {
  it("reads Double and Single off the meter boxes' product, and leaves the rest one piece", () => {
    expect(mbKindOfProduct("DMB GI V2.3")).toBe("D");
    expect(mbKindOfProduct("DMB Repair")).toBe("D");
    expect(mbKindOfProduct("SMB GI V2.1")).toBe("S");
    expect(mbKindOfProduct("smb repair")).toBe("S");
    expect(mbKindOfProduct("CTMB")).toBeNull();
    expect(mbKindOfProduct("Remote MB")).toBeNull();
    expect(mbKindOfProduct("USS")).toBe("U");
    expect(mbKindOfProduct("LSS")).toBeNull();
    expect(mbKindOfProduct(null)).toBeNull();
  });
});

describe("the parts' codes and names", () => {
  it("keeps eight parts apart from the transformers' codes and the panel's", () => {
    expect(MB_PARTS).toHaveLength(8);
    expect(LV_ITEMS).toEqual([LV_ITEM, ...MB_PARTS.map((p) => MB_PART_ITEM[p]), "USS-SKID", "USS-CASE"]);
  });

  it("names a part the way the drawing does, double or single", () => {
    expect(mbPartName("BOX", "D")).toBe("DM Box assy");
    expect(mbPartName("BOX", "S")).toBe("SM Box assy");
    expect(mbPartName("DOOR", "D")).toBe("Main doors");
    expect(mbPartName("HNG", "S")).toBe("Hinge cover");
    expect(mbPartName("INS", "D")).toBe("DM Insulation cover 2.1");
    expect(mbPartName("INS", "S")).toBe("SM Insulation cover");
    expect(lvItemLabel("MB-GLS", "D")).toBe("DM Door glass holder");
    expect(lvItemLabel(LV_ITEM, null)).toBe("Panel");
    expect(lvItemLabel(LV_ITEM, "S")).toBe("Whole box");
  });
});

describe("three hinge covers and two door glass holders a box", () => {

  it("names what one box takes: 3 and 2, one of every other part — Double and Single alike, and a USS panel's", () => {
    expect(MB_PARTS.map(partPerBox)).toEqual([1, 1, 1, 1, 1, 3, 2, 1]);
    expect(partPerBoxTag("HNG")).toBe("×3");
    expect(partPerBoxTag("GLS")).toBe("×2");
    expect(partPerBoxTag("DOOR")).toBeNull();
    expect(partPerBoxWords("HNG")).toBe("3 per box — counted in pieces");
    expect(partPerBoxWords("BOX")).toBeNull();
    expect(madeOfLabel("D", "MB")).toBe("Double meter box");
    expect(madeOfLabel(null, "MB")).toMatch(/neither DMB nor SMB/);
    expect(madeOfLabel(null, "")).toBeNull();
  });

});

describe("a USS panel, skid and case", () => {

  it("names its parts and its whole", () => {
    expect(lvItemLabel("USS-SKID", "U")).toBe("Skid");
    expect(lvItemLabel("USS-CASE", null)).toBe("Case");
    expect(lvItemLabel(LV_ITEM, "U")).toBe("Whole panel");
  });

});
