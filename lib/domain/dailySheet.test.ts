import { describe, expect, it } from "vitest";
import {
  absentOf, attendanceDept, dayManpower, attendanceHours, attendanceIssue, attendanceWarning, cellQty, dailyLvIssue, dailyLvItem, dailyReadOfAi, dailyTrIssue, dayInText,
  lvPartOfName, lvSaveOrder, lvStepWord, readDailySheet, trItemWord, trSaveOrder, trStageWord, type DailyLvOrder, type SheetGrid,
} from "./dailySheet";
import type { PhotoOrder } from "./photoOutput";

// The plant's report as its workbook reads (merged headings filled across their columns).
const TR: SheetGrid = {
  name: "Transformers (TR)",
  cells: [
    ["Daily Production Report — 23 Nov 2026", "Daily Production Report — 23 Nov 2026"],
    [],
    ["SOI", "MO NO.", "FG NO.", "Required", "Fin", "CF Core Frame", "CF Core Frame", "CF Core Frame", "CF Core Frame", "TC Top Cover", "TC Top Cover", "AR Arrester Bracket"],
    ["SOI", "MO NO.", "FG NO.", "Required", "Fin", "FAB", "WELD", "SHB", "DLV", "FAB", "PAINT", "PAINT"],
    ["S01", "PF01/MO/1", "BOM-A", 24, null, 3, 2, null, 1, "-", 10, 4],
    ["S02", "PF01/MO/2", "BOM-B", 8, 8, null, null, null, null, null, null, null],
    ["Total", null, null, 32, 8, 3, 2, 0, 1, 0, 10, 4],
  ],
};
const ATT: SheetGrid = {
  name: "Attendance (LV)",
  cells: [
    ["Daily Production Report — 23 Nov 2026"],
    [],
    ["Department", "Roster", "Present", "Absent", "Overtime"],
    ["LV Punching", 18, 12, 9, 3],
    ["LV Welding", null, null, null, null],
    ["LV Painting", 16, 16, 0, 14],
    ["Total", 34, 28, 9, 17],
  ],
};
const MB: SheetGrid = {
  name: "Meter Box",
  cells: [
    ["Daily Production Report — 23 Nov 2026"],
    [],
    ["SO", "MO", "BOM", "Part", "Punching", "Laser GF Cutting", "Pressing", "Bending", "Welding", "Painting"],
    ["MIX", "SF01/MO/9-001", "MEC-1", "SM Box assy", "-", 5, null, null, "-", 30],
    [null, null, null, "SM Bottom cover assy", null, null, 150, null, null, null],
    [null, null, null, "Hinge Cover", 260, null, null, 520, 7, null],
  ],
};

describe("readDailySheet", () => {
  const r = readDailySheet([TR, ATT, MB], "report.xlsx");
  it("reads the report's day off its title", () => expect(r.sheetDate).toBe("2026-11-23"));
  it("reads each component's stages under its heading, skipping dashes, blanks and the Total row", () => {
    expect(r.tr.map((x) => `${x.mo} ${x.item} ${x.dept} ${x.qty}`)).toEqual([
      "PF01/MO/1 CF Cut 3", "PF01/MO/1 CF Welding 2", "PF01/MO/1 CF Delivered 1", "PF01/MO/1 TC Painting 10", "PF01/MO/1 AR Painting 4",
    ]);
    expect(r.tr[0]).toMatchObject({ sheet: "Transformers (TR)", rowNum: 5, bom: "BOM-A" });
  });
  it("says what it left out", () => {
    expect(r.notes.some((n) => n.includes('"Fin"') && n.includes("8 pcs"))).toBe(true);
    expect(r.notes.some((n) => n.includes("Welding (7 pcs)"))).toBe(true);
    expect(r.notes.some((n) => n.includes("LV Welding has no figures"))).toBe(true);
  });
  it("carries a meter box's MO down to its part lines; laser cutting is punching, the press its own step", () => {
    expect(r.lv.map((x) => `${x.mo} ${x.part} ${x.step} ${x.qty}`)).toEqual([
      "SF01/MO/9-001 SM Box assy Punching 5", "SF01/MO/9-001 SM Box assy Painting 30",
      "SF01/MO/9-001 SM Bottom cover assy Pressing 150",
      "SF01/MO/9-001 Hinge Cover Punching 260", "SF01/MO/9-001 Hinge Cover Bending 520",
    ]);
  });
  it("reads attendance per department, on its line", () => {
    expect(r.attendance.map((a) => [a.dept, a.roster, a.present, a.absent, a.overtime, a.line])).toEqual([
      ["Punching", 18, 12, 9, 3, "LV"], ["PaintingLV", 16, 16, 0, 14, "LV"],
    ]);
  });
  it("names a sheet of a layout it does not know", () => {
    const x = readDailySheet([{ name: "Scrap", cells: [["Steel", 4]] }]);
    expect(x.unread).toEqual(["Scrap"]);
  });
});

describe("words", () => {
  it("reads the stages, the components and the dates as the plant writes them", () => {
    expect(["FAB", "WELD", "SHB", "PAINT", "DLV", "Fin"].map(trStageWord)).toEqual(["Cut", "Welding", "ShotBlast", "Painting", "Delivered", null]);
    expect(["CF Core Frame", "TN Tank", "Mono Box", "Fin"].map(trItemWord)).toEqual(["CF", "TN", "MB", null]);
    expect(["Laser Blanking\nCoil Cutting", "Pressing", "Bending", "Welding"].map(lvStepWord)).toEqual(["Punching", "Pressing", "Bending", "Welding"]);
    expect(dayInText("Daily_Fabrication_Report_23-11-2026.xlsx")).toBe("2026-11-23");
    expect(dayInText("31 Feb 2026")).toBeNull();
    expect([cellQty("-"), cellQty(" 12 "), cellQty(0), cellQty(3.6), cellQty("30/30")]).toEqual([0, 12, 0, 4, 0]);
  });
  it("names a meter box's parts", () => {
    expect(["SM Inner Top door assy", "Main Doors", "DM Bottom Cover", "Glass Holder", "SKID Base", "DM Box assy", "Accessories"].map(lvPartOfName))
      .toEqual(["ITD", "DOOR", "BTM", "GLS", "SKID", "BOX", null]);
    expect([attendanceDept("Fabrication", "TR"), attendanceDept("ShotBlast", "TR"), attendanceDept("LV Bending", "LV"), attendanceDept("LV Welding", "LV")]).toEqual(["Cut", "ShotBlast", "Bending", ""]);
  });
});

const trOrders: PhotoOrder[] = [
  { mo: "PF01/MO/1", bom: "BOM-A", kva: null, required: 24, onHold: false },
  { mo: "PF01/MO/3", bom: "BOM-A", kva: null, required: 5, onHold: true },
];
const lvOrders: DailyLvOrder[] = [
  { mo: "SF01/MO/9-001", bom: "MEC-1", kva: null, required: 100, onHold: false, parts: ["MB-BOX", "MB-BTM", "MB-HNG"] },
  { mo: "SF01/MO/12", bom: "FG-1", kva: null, required: 2, onHold: false, parts: [] },
];

describe("checks before saving", () => {
  it("a transformer line needs an open order, a stage its component takes, and the key", () => {
    const ok = { mo: "PF01/MO/1", item: "TC" as const, dept: "Painting" as const, qty: 3 };
    expect(dailyTrIssue(ok, trOrders, ["Painting"])).toBeNull();
    expect(dailyTrIssue({ ...ok, mo: "PF01/MO/9" }, trOrders, ["Painting"])).toMatch(/no open transformer order/);
    expect(dailyTrIssue({ ...ok, mo: "PF01/MO/3" }, trOrders, ["Painting"])).toMatch(/on hold/);
    expect(dailyTrIssue({ ...ok, item: "CF" }, trOrders, ["Painting"])).toMatch(/shot blasted, not painted/);
    expect(dailyTrIssue(ok, trOrders, ["Cut"])).toMatch(/do not record Painting/);
  });
  it("an LV line records on its part, or the whole of a one-piece order; only pressed parts are pressed", () => {
    expect(dailyLvItem("SM Box assy", lvOrders[0])).toBe("MB-BOX");
    expect(dailyLvItem("Main Doors", lvOrders[0])).toBe("");
    expect(dailyLvItem("CT-Meter box Assy", lvOrders[1])).toBe("PNL");
    const row = { mo: "SF01/MO/9-001", item: "MB-HNG", step: "Pressing" as const, qty: 4 };
    expect(dailyLvIssue(row, lvOrders, ["Pressing"])).toMatch(/Only a meter box's Box assy/);
    expect(dailyLvIssue({ ...row, item: "MB-BTM" }, lvOrders, ["Pressing"])).toBeNull();
    expect(dailyLvIssue({ ...row, item: "" }, lvOrders, ["Pressing"])).toMatch(/Pick the part/);
  });
  it("attendance: man-hours, the absent from the man-power, and a roster that does not add up", () => {
    expect(attendanceHours({ present: 35, overtime: 20 }, 8, 3)).toEqual({ hours: 340, overtimeHours: 60 });
    const a = { dept: "Cut" as const, roster: 37, present: 35, absent: 2, overtime: 20 };
    expect(attendanceIssue(a, ["Cut"])).toBeNull();
    expect(attendanceIssue({ ...a, overtime: 40 }, ["Cut"])).toMatch(/more than the 35 present/);
    expect(attendanceIssue({ ...a, present: 40 }, ["Cut"])).toMatch(/more than the 37 man-power/);
    expect(attendanceIssue({ ...a, dept: "" }, ["Cut"])).toMatch(/no attendance/);
    expect(attendanceIssue(a, ["Welding"])).toMatch(/do not record/);
    expect(absentOf({ roster: 37, present: 35, absent: null })).toBe(2);
    expect(absentOf({ roster: 18, present: 12, absent: 9 })).toBe(9);
    expect(attendanceWarning(a)).toBeNull();
    expect(attendanceWarning({ roster: 18, present: 12, absent: 9 })).toMatch(/not the roster's 18/);
  });
  it("saves an order's stages in pipeline order", () => {
    expect(trSaveOrder([{ mo: "B", dept: "Painting" }, { mo: "A", dept: "Delivered" }, { mo: "A", dept: "Cut" }])).toEqual([{ mo: "A", dept: "Cut" }, { mo: "A", dept: "Delivered" }, { mo: "B", dept: "Painting" }]);
    expect(lvSaveOrder([{ mo: "A", step: "Painting" }, { mo: "A", step: "Pressing" }, { mo: "A", step: "Punching" }]).map((x) => x.step)).toEqual(["Punching", "Pressing", "Painting"]);
  });
});

describe("dailyReadOfAi", () => {
  it("keeps what fits and drops the rest", () => {
    const r = dailyReadOfAi({
      tr: [{ sheet: "TR", row: 5, mo: "PF01/MO/1", item: "tc", dept: "Painting", qty: 3 }, { mo: "x", item: "ZZ", dept: "Cut", qty: 1 }, { mo: "y", item: "CF", dept: "Cut", qty: 0 }],
      lv: [{ sheet: "MB", row: 4, mo: "SF01/MO/9-001", part: "Hinge", item: "MB-HNG", step: "Bending", qty: 5 }, { mo: "z", part: "", item: "?", step: "Welding", qty: 2 }],
      attendance: [{ sheet: "A", row: 4, line: "TR", label: "Fabrication", roster: 37, present: 35, absent: 2, overtime: 20 }],
      sheetDate: "2026-11-23",
      notes: ["Present + absent ≠ roster on LV Punching."],
    }, "2026-11-24");
    expect(r.tr).toHaveLength(1);
    expect(r.tr[0]).toMatchObject({ item: "TC", dept: "Painting", qty: 3, rowNum: 5 });
    expect(r.lv).toHaveLength(1);
    expect(r.attendance[0]).toMatchObject({ dept: "Cut", present: 35, overtime: 20 });
    expect(r.sheetDate).toBe("2026-11-23");
    expect(r.notes).toHaveLength(1);
    expect(dailyReadOfAi({ sheetDate: "2026-12-01" }, "2026-11-24").sheetDate).toBeNull();
  });
});

describe("dayManpower", () => {
  it("keeps the figure the day was recorded with", () => {
    expect(dayManpower({ source: "sheet", roster: 37, listed: 30 })).toBe(37);
    expect(dayManpower({ source: "manual", roster: 12, listed: 0 })).toBe(12);
    expect(dayManpower({ source: "roster", roster: 9, listed: 10 })).toBe(9);
  });
  it("takes the registered workers for a day not recorded yet", () => {
    expect(dayManpower({ source: null, roster: null, listed: 32 })).toBe(32);
    expect(dayManpower({ source: "manual", roster: null, listed: 28 })).toBe(28);
    expect(dayManpower({ source: null, roster: null, listed: 0 })).toBeNull();
  });
});
