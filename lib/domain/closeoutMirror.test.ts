import { describe, expect, it } from "vitest";
import { allocationOfNote, familyToLower, followsLedgerDown, isUntouched, mirrorFgCode, mirrorSource, sameProduct, sourceLabel } from "./closeoutMirror";

describe("mirrorSource", () => {
  it("is painting for any painted component, shot blast for the core only", () => {
    expect(mirrorSource("Painting", "TN")).toBe("painting");
    expect(mirrorSource("Painting", "TC")).toBe("painting");
    expect(mirrorSource("ShotBlast", "CF")).toBe("shotblast");
    expect(mirrorSource("ShotBlast", "TN")).toBeNull();
    expect(mirrorSource("Welding", "TN")).toBeNull();
    expect(mirrorSource("Cut", "CF")).toBeNull();
  });
  it("is nothing for painting on the core frame — that component skips the booth, so such a row is a mistake, not a close", () => {
    expect(mirrorSource("Painting", "CF")).toBeNull();
  });
});

describe("mirrorFgCode", () => {
  it("copies the prior row's code as it is when it is of the closing's BOM", () => {
    expect(mirrorFgCode("fb-051-12011e16m13", "TC", "12011E16M13")).toEqual({ fgCode: "FB-051-12011E16M13", guessed: false });
    expect(mirrorFgCode("fb-051-12011e16m13", "TC", "")).toEqual({ fgCode: "FB-051-12011E16M13", guessed: false });
    expect(mirrorFgCode("tc-special", "TC", "12011E16M13")).toEqual({ fgCode: "TC-SPECIAL", guessed: false });
  });
  it("composes the closing's own BOM over a prior row of another BOM — the SOI holds several", () => {
    expect(mirrorFgCode("fb-051-12011e12m12", "TC", "12011E16M13")).toEqual({ fgCode: "FB-051-12011E16M13", guessed: true });
    // a part without a code keeps the prior's rather than nothing
    expect(mirrorFgCode("mb-x-12011e12m12", "MB", "12011E16M13")).toEqual({ fgCode: "MB-X-12011E12M12", guessed: false });
  });
  it("composes part + BOM and says it guessed when there is no prior row", () => {
    expect(mirrorFgCode(null, "TN", "14003e11m11")).toEqual({ fgCode: "FB-022-14003E11M11", guessed: true });
    expect(mirrorFgCode("  ", "CF", "14003E11M11")).toEqual({ fgCode: "FB-058-14003E11M11", guessed: true });
  });
  it("leaves it empty for a part without a code", () => {
    expect(mirrorFgCode(null, "MB", "14003E11M11")).toEqual({ fgCode: "", guessed: true });
    expect(mirrorFgCode(null, "TN", "")).toEqual({ fgCode: "", guessed: true });
  });
});

describe("sameProduct", () => {
  it("folds the sheet's names and the abbreviations together", () => {
    expect(sameProduct("Top Cover", "TC")).toBe(true);
    expect(sameProduct("top-cover", "Top Cover")).toBe(true);
    expect(sameProduct("Tank", "Top Cover")).toBe(false);
  });
});

describe("isUntouched", () => {
  it("is true only while no MO, the starting status and no notes", () => {
    expect(isUntouched({ closeoutMo: "", status: "MO to be close", notes: [] })).toBe(true);
    expect(isUntouched({ closeoutMo: "", status: "MO to be close", notes: 0 })).toBe(true);
    expect(isUntouched({ closeoutMo: "SF01/MO/1", status: "MO to be close", notes: [] })).toBe(false);
    expect(isUntouched({ closeoutMo: "", status: "Pending", notes: [] })).toBe(false);
    expect(isUntouched({ closeoutMo: "", status: "MO to be close", notes: [{}] })).toBe(false);
  });
});

describe("sourceLabel", () => {
  it("names the born rows and says nothing for a typed one", () => {
    expect(sourceLabel("painting")).toBe("from Painting");
    expect(sourceLabel("shotblast")).toBe("from Shot Blast");
    expect(sourceLabel("manual")).toBeNull();
  });
});

describe("followsLedgerDown", () => {
  it("gives way while the ERP has not closed the row, worked or not", () => {
    for (const s of ["MO to be close", "Pending", "Blocked", "anything typed"]) expect(followsLedgerDown(s)).toBe(true);
    for (const s of ["Done", "closed", "Cancelled", "canceled"]) expect(followsLedgerDown(s)).toBe(false);
  });
});

describe("familyToLower", () => {
  it("takes the newest open rows first, cancelling one brought to nothing", () => {
    // 6 on the MO (row 1), 4 split off waiting for one (row 2): 5 taken off
    expect(familyToLower([{ id: 1, qty: 6, status: "MO to be close" }, { id: 2, qty: 4, status: "MO to be close" }], 5)).toEqual({ lower: [{ id: 2, qty: 0 }, { id: 1, qty: 5 }], stuck: 0 });
  });
  it("never lowers a row closed on the ERP, and says what only those hold", () => {
    expect(familyToLower([{ id: 1, qty: 7, status: "Done" }, { id: 2, qty: 3, status: "Pending" }], 5)).toEqual({ lower: [{ id: 2, qty: 0 }], stuck: 2 });
  });
  it("counts a cancelled row for nothing, and nothing taken off changes nothing", () => {
    expect(familyToLower([{ id: 1, qty: 4, status: "Cancelled" }, { id: 2, qty: 2, status: "MO to be close" }], 3)).toEqual({ lower: [{ id: 2, qty: 0 }], stuck: 1 });
    expect(familyToLower([{ id: 1, qty: 4, status: "MO to be close" }], 0)).toEqual({ lower: [], stuck: 0 });
  });
  it("keeps thousandths", () => {
    expect(familyToLower([{ id: 1, qty: 1.5, status: "MO to be close" }], 0.2)).toEqual({ lower: [{ id: 1, qty: 1.3 }], stuck: 0 });
  });
});

describe("allocationOfNote", () => {
  it("reads the planner's own note form", () => {
    expect(allocationOfNote("SF01/MO/20442-002 QTY 9")).toEqual({ mo: "SF01/MO/20442-002", qty: 9 });
    expect(allocationOfNote("  sf01/mo/21098-002 qty 1 ")).toEqual({ mo: "SF01/MO/21098-002", qty: 1 });
    expect(allocationOfNote("SF01/MO/20440-008 QTY 1.5")).toEqual({ mo: "SF01/MO/20440-008", qty: 1.5 });
    expect(allocationOfNote("linked SF01/MO/1 and set its quantity producing 0 → 2 of 5.")).toBeNull();
    expect(allocationOfNote("PF01/MO/46905 QTY 1")).toBeNull();
    expect(allocationOfNote("SF01/MO/1 QTY 0")).toBeNull();
  });
});
