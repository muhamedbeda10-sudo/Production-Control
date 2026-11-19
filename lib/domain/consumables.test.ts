import { describe, it, expect } from "vitest";
import { LOG_IDS_MAX, consumablesPeriod, readLogIds, canEditIssue, sameSnapshot, cleanText, departmentLabel, factoryDateTimeLabel, parseQty, matchCatalogueItem, groupLabel, resolveDepartment, NOT_LINKED } from "./consumables";
import { factoryDayISO, factoryDayStart } from "./dates";

describe("parseQty", () => {
  it("takes whole and decimal quantities", () => {
    expect(parseQty("3").qty).toBe(3);
    expect(parseQty(" 0.5 ").qty).toBe(0.5);
    expect(parseQty(".25").qty).toBe(0.25);
    expect(parseQty("12.125").qty).toBe(12.125);
  });

  it("refuses zero, negatives, text and too many decimals", () => {
    expect(parseQty("").error).toMatch(/Enter the quantity/);
    expect(parseQty("0").error).toMatch(/more than zero/);
    expect(parseQty("-2").error).toMatch(/must be a number/);
    expect(parseQty("2 boxes").error).toMatch(/must be a number/);
    expect(parseQty("1e3").error).toMatch(/must be a number/);
    expect(parseQty("1.2345").error).toMatch(/at most 3 decimals/);
  });

  it("refuses an absurd quantity", () => {
    expect(parseQty("1000001").error).toMatch(/cannot exceed/);
    expect(parseQty("1000000").qty).toBe(1_000_000);
  });
});

describe("groupLabel", () => {
  it("names a whole department with its count, and a few workers by name", () => {
    const w = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `W${i + 1}` }));
    expect(groupLabel("department", "WeldingTX", w(12))).toBe("Whole Welding TX (12)");
    expect(groupLabel("workers", "WeldingTX", w(2))).toBe("2 workers: W1, W2");
    expect(groupLabel("workers", "WeldingTX", w(5))).toBe("5 workers: W1, W2, W3 +2");
  });
});

describe("resolveDepartment", () => {
  it("stores a section by its code, picked or typed by name", () => {
    expect(resolveDepartment("WeldingTX", [])).toBe("WeldingTX");
    expect(resolveDepartment("welding tx", [])).toBe("WeldingTX");
    expect(resolveDepartment("  Shot   Blasting ", [])).toBe("ShotBlast");
    expect(resolveDepartment("quality control", [])).toBe("Quality");
    expect(resolveDepartment("Leak Testing", [])).toBe("LeakTest");
  });

  it("reuses the first spelling of a department already used", () => {
    expect(resolveDepartment("maintenance", ["Maintenance", "Store"])).toBe("Maintenance");
    expect(resolveDepartment("STORE", ["Maintenance", "Store"])).toBe("Store");
  });

  it("keeps a new department as typed, whitespace cleaned", () => {
    expect(resolveDepartment("  Tool   Room ", ["Maintenance"])).toBe("Tool Room");
  });

  it("files a department typed under a section's name in the section, even if it was typed before", () => {
    expect(resolveDepartment("Quality Control", ["Quality Control"])).toBe("Quality");
  });
});

describe("departmentLabel", () => {
  it("shows a section's label and a typed department as is", () => {
    expect(departmentLabel("PaintingLV")).toBe("USS Painting");
    expect(departmentLabel("Maintenance")).toBe("Maintenance");
  });
  it("shows the stored not-linked department as Not linked", () => {
    expect(departmentLabel(NOT_LINKED)).toBe("Not linked");
  });
});

describe("factory time", () => {
  it("labels a moment on the factory's clock", () => {
    // 11:05 UTC in September = 14:05 in Cairo (summer time, UTC+3)
    expect(factoryDateTimeLabel(new Date("2026-09-28T11:05:00Z"))).toBe("28/09/2026 14:05");
    // January: UTC+2
    expect(factoryDateTimeLabel(new Date("2026-01-10T22:30:00Z"))).toBe("11/01/2026 00:30");
  });

  it("finds the first instant of a factory day, summer and winter", () => {
    expect(factoryDayStart("2026-09-28")?.toISOString()).toBe("2026-09-27T21:00:00.000Z");
    expect(factoryDayStart("2026-01-11")?.toISOString()).toBe("2026-01-10T22:00:00.000Z");
    expect(factoryDayStart("nope")).toBeNull();
  });

  it("round-trips with factoryDayISO across the year", () => {
    for (const iso of ["2026-03-01", "2026-04-24", "2026-04-25", "2026-06-15", "2026-10-29", "2026-10-30", "2026-10-31", "2026-12-31"]) {
      const start = factoryDayStart(iso)!;
      expect(factoryDayISO(start)).toBe(iso);
      expect(factoryDayISO(new Date(start.getTime() - 1))).not.toBe(iso);
    }
  });

  it("cleans text", () => {
    expect(cleanText("  a \n\t b ")).toBe("a b");
    expect(cleanText(null)).toBe("");
  });
});

describe("canEditIssue", () => {
  const recorder = { id: 5, isAdmin: false, canRecord: true };
  it("lets the recorder edit his own rows only", () => {
    expect(canEditIssue(recorder, { recordedById: 5 })).toBe(true);
    expect(canEditIssue(recorder, { recordedById: 6 })).toBe(false);
    expect(canEditIssue(recorder, { recordedById: null })).toBe(false);
  });
  it("takes it back when the permission goes", () => {
    expect(canEditIssue({ ...recorder, canRecord: false }, { recordedById: 5 })).toBe(false);
  });
  it("lets an admin edit any row", () => {
    expect(canEditIssue({ id: 1, isAdmin: true, canRecord: false }, { recordedById: 6 })).toBe(true);
    expect(canEditIssue({ id: 1, isAdmin: true, canRecord: false }, { recordedById: null })).toBe(true);
  });
});

describe("snapshots", () => {
  const a = { item: "Gloves", qty: 2, department: "WeldingTX", workerId: 7, workerEmpId: "1203", workerName: "Sayed", notes: null };

  it("compares by value, the worker by id", () => {
    expect(sameSnapshot(a, { ...a, workerName: "Sayed Ali" })).toBe(true);
    expect(sameSnapshot(a, { ...a, qty: 3 })).toBe(false);
    expect(sameSnapshot(a, { ...a, notes: "x" })).toBe(false);
  });

});

describe("matchCatalogueItem", () => {
  const cat = [
    { id: 1, name: "Cleaning Cloth", code: "C-CON-CLEAN-CLOTH" },
    { id: 2, name: "Grinding Disk 115x6x22.23mm", code: "C-CON-GRD-115x6x22.23" },
    { id: 3, name: "Black Marker", code: null },
  ];
  it("finds a pasted name whatever its case and spacing, and a size's × or x", () => {
    expect(matchCatalogueItem("  cleaning   CLOTH\n", cat)?.id).toBe(1);
    expect(matchCatalogueItem("Grinding Disk 115×6×22.23mm", cat)?.id).toBe(2);
    expect(matchCatalogueItem("grinding disk 115 x 6 x 22.23mm", cat)?.id).toBe(2);
  });
  it("finds an item by its code, or as the dropdown showed it", () => {
    expect(matchCatalogueItem("c-con-clean-cloth", cat)?.id).toBe(1);
    expect(matchCatalogueItem("Cleaning Cloth · C-CON-CLEAN-CLOTH", cat)?.id).toBe(1);
  });
  it("names nothing for an item outside the catalogue, or nothing typed", () => {
    expect(matchCatalogueItem("Spare fuse 10A", cat)).toBeNull();
    expect(matchCatalogueItem("Cleaning", cat)).toBeNull();
    expect(matchCatalogueItem("   ", cat)).toBeNull();
  });
});

describe("the consumables' period", () => {
  const today = "2026-10-26";
  it("opens on today, and reads a period the right way round with its words and stamp", () => {
    expect(consumablesPeriod({}, today)).toMatchObject({ from: today, to: today, label: "today", stamp: today });
    expect(consumablesPeriod({ from: "2026-10-20", to: "2026-10-01" }, today)).toMatchObject({ from: "2026-10-01", to: "2026-10-20", stamp: "2026-10-01_to_2026-10-20" });
  });
  it("holds a period to the last year and today, and ignores what is not a day", () => {
    expect(consumablesPeriod({ from: "2020-01-01", to: "2030-01-01" }, today)).toMatchObject({ from: "2025-10-26", to: today });
    expect(consumablesPeriod({ from: "soon", to: ["2026-10-01"] }, today)).toMatchObject({ from: today, to: today });
  });
});

describe("the hand-outs a link opens the log on", () => {
  it("reads whole positive ids, once each, and at most LOG_IDS_MAX", () => {
    expect(readLogIds("12, 15,12,-3,abc,0,7.5")).toEqual([12, 15]);
    expect(readLogIds("")).toBeNull();
    expect(readLogIds(undefined)).toBeNull();
    expect(readLogIds("x,y")).toBeNull();
    expect(readLogIds(Array.from({ length: LOG_IDS_MAX + 20 }, (_, i) => i + 1).join(","))).toHaveLength(LOG_IDS_MAX);
  });
});
