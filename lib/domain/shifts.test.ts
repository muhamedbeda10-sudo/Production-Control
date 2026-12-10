import { describe, expect, it } from "vitest";
import { DEPT_CENTRES, ROSTER_DEPTS, ROSTER_DEPT_LINE, isRosterDept, centreOf, machineWorkCentre, SHIFTS, attendanceLine, attendanceOf, dayTotals, otherShift, overtimeFits, shiftCodeOr, roundOvertime, shiftSplit, hoursOfShift, isShiftCode, lineHours, attendanceHours } from "./shifts";

describe("lineHours", () => {
  it("is the shift plus overtime, nothing when absent", () => {
    expect(lineHours({ present: true, shift: "S9", overtimeH: 0 })).toBe(8);
    expect(lineHours({ present: true, shift: "S11", overtimeH: 3 })).toBe(11);
    expect(lineHours({ present: false, shift: "S11", overtimeH: 3 })).toBe(0);
    expect(lineHours({ present: true, shift: "S9", overtimeH: -2 })).toBe(8);
    expect(lineHours({ present: true, shift: "S9", overtimeH: NaN })).toBe(8);
  });
});

describe("dayTotals", () => {
  it("counts the present, sums their hours and overtime, and loads the machines", () => {
    const t = dayTotals([
      { present: true, shift: "S9", overtimeH: 3, machineId: 1 },
      { present: true, shift: "S11", overtimeH: 0, machineId: 1 },
      { present: false, shift: "S9", overtimeH: 3, machineId: 2 },
      { present: true, shift: "S9", overtimeH: 1.5, machineId: null },
    ]);
    expect(t).toEqual({ workers: 4, present: 3, hours: 28.5, overtimeH: 4.5, byMachine: { 1: 19 } });
  });
  it("is all zero for an empty department", () => {
    expect(dayTotals([])).toEqual({ workers: 0, present: 0, hours: 0, overtimeH: 0, byMachine: {} });
  });
});

describe("the plant's shape", () => {
  it("runs 8 base hours on both shifts after each break", () => {
    expect(SHIFTS).toEqual({ S9: 8, S11: 8 });
    expect(isShiftCode("S11")).toBe(true);
    expect(isShiftCode("S8")).toBe(false);
  });
  it("lists people for the transformers' four departments and the panels' three — the panels' welding keeps no shift record", () => {
    expect(ROSTER_DEPTS).toEqual(["Cut", "Welding", "ShotBlast", "Painting", "Punching", "Bending", "PaintingLV"]);
    expect(isRosterDept("WeldingLV")).toBe(false);
    expect(isRosterDept("PaintingLV")).toBe(true);
    expect(ROSTER_DEPTS.filter((d) => ROSTER_DEPT_LINE[d] === "LV")).toEqual(["Punching", "Bending", "PaintingLV"]);
  });

});

describe("shift hours the planner sets", () => {
  const hrs = { short: 8, long: 12, overtime: 2 };
  it("counts a day with the hours in force, not the ones in the code", () => {
    expect(lineHours({ present: true, shift: "S9", overtimeH: 0 }, hrs)).toBe(8);
    expect(lineHours({ present: true, shift: "S11", overtimeH: 2 }, hrs)).toBe(14);
    expect(lineHours({ present: false, shift: "S11", overtimeH: 2 }, hrs)).toBe(0);
    expect(hoursOfShift("S11", hrs)).toBe(12);
  });
  it("uses 8 base hours and optional 3 overtime hours by default", () => {
    expect(lineHours({ present: true, shift: "S9", overtimeH: 0 })).toBe(8);
    expect(lineHours({ present: true, shift: "S11", overtimeH: 3 })).toBe(11);
  });
  it("totals a day with them", () => {
    const t = dayTotals([
      { present: true, shift: "S11", overtimeH: 2, machineId: 1 },
      { present: true, shift: "S9", overtimeH: 0, machineId: 1 },
      { present: false, shift: "S9", overtimeH: 0 },
    ], hrs);
    expect(t.hours).toBe(22);
    expect(t.byMachine[1]).toBe(22);
    expect(t.present).toBe(2);
  });
});

describe("who came on which shift", () => {
  const hrs = { short: 8, long: 11, overtime: 3 };
  it("reads one choice — day, night or absent — off a line, and unset while the day has no record", () => {
    expect(attendanceOf({ recorded: false, present: false, shift: "S9" })).toBe("unset");
    expect(attendanceOf({ recorded: true, present: false, shift: "S11" })).toBe("absent");
    expect(attendanceOf({ recorded: true, present: true, shift: "S9" })).toBe("day");
    expect(attendanceOf({ recorded: true, present: true, shift: "S11" })).toBe("night");
    // a line from the database is recorded by being there
    expect(attendanceOf({ present: true, shift: "S11" })).toBe("night");
  });

  it("keeps overtime on either shift, clearing it for absence or a different shift", () => {
    expect(attendanceLine("day", { overtimeH: 3 })).toEqual({ present: true, shift: "S9", overtimeH: 3 });
    expect(attendanceLine("night", { shift: "S11", overtimeH: 3 })).toEqual({ present: true, shift: "S11", overtimeH: 3 });
    expect(attendanceLine("night", { shift: "S9", overtimeH: 3 })).toEqual({ present: true, shift: "S11", overtimeH: 0 });
    expect(attendanceLine("absent", { overtimeH: 3 })).toEqual({ present: false, shift: "S9", overtimeH: 0 });
    expect(attendanceLine("day", { overtimeH: 0 }, true)).toEqual({ present: false, shift: "S9", overtimeH: 0 });
  });

  it("swaps a crew's shift, and reads an unknown stored shift as days", () => {
    expect(otherShift("S9")).toBe("S11");
    expect(otherShift("S11")).toBe("S9");
    expect(shiftCodeOr("S11")).toBe("S11");
    expect(shiftCodeOr("night")).toBe("S9");
    expect(shiftCodeOr(null)).toBe("S9");
  });

  it("splits the day's people and man-hours by shift", () => {
    const s = shiftSplit([
      { recorded: true, present: true, shift: "S9", overtimeH: 3 },
      { recorded: true, present: true, shift: "S9", overtimeH: 0 },
      { recorded: true, present: true, shift: "S11", overtimeH: 0 },
      { recorded: true, present: false, shift: "S9", overtimeH: 0 },
      { recorded: false, present: false, shift: "S9", overtimeH: 0 },
    ], hrs);
    expect(s).toEqual({
      workers: 5,
      day: { people: 2, hours: 19, overtimePeople: 1, overtimeH: 3 },
      night: { people: 1, hours: 11, overtimePeople: 0, overtimeH: 0 },
      absent: 1,
      unset: 1,
      hours: 30,
    });
    // the same man-hours the day's total counts
    expect(s.hours).toBe(dayTotals([
      { present: true, shift: "S9", overtimeH: 3 }, { present: true, shift: "S9", overtimeH: 0 }, { present: true, shift: "S11", overtimeH: 0 },
    ], hrs).hours);
  });

  it("an empty list is all zeros", () => {
    expect(shiftSplit([])).toEqual({ workers: 0, day: { people: 0, hours: 0, overtimePeople: 0, overtimeH: 0 }, night: { people: 0, hours: 0, overtimePeople: 0, overtimeH: 0 }, absent: 0, unset: 0, hours: 0 });
  });
});

describe("work centres", () => {
  it("books a Fabrication worker to his section's centre, the day's own when it is Fabrication's", () => {
    expect(centreOf("Cut", ["BendingTX"])).toBe("Bending");
    expect(centreOf("Cut", ["Channels"])).toBe("Bending");
    expect(centreOf("Cut", ["Fins"], "Cutting")).toBe("Cutting");
    // a centre that is not Fabrication's is ignored
    expect(centreOf("Cut", ["Fins"], "Welding")).toBe("Fins");
    expect(centreOf("Cut", [])).toBe("Cutting");
    expect(centreOf("Welding", ["WeldingTX"])).toBeNull();
    expect(centreOf("PaintingLV", ["PaintingLV"])).toBeNull();
  });

  it("counts a machine's hours at its work centre — tubes and roll blanks are cutting", () => {
    expect(machineWorkCentre("Cut", "Tubes")).toBe("Cutting");
    expect(machineWorkCentre("Cut", "Bending")).toBe("Bending");
    expect(machineWorkCentre("Painting", "Line")).toBe("Painting");
    expect(machineWorkCentre("Punching", "Line")).toBeNull();
    expect(machineWorkCentre("Cut", "SomethingNew")).toBeNull();
    expect(DEPT_CENTRES.Cut).toEqual(["Cutting", "Bending", "Fins"]);
  });
});

describe("night overtime", () => {
  it("counts 8 without OT and 11 with OT, including machine and split totals", () => {
    const night = { present: true, shift: "S11" as const, overtimeH: 3, machineId: 7 };
    expect(lineHours({ ...night, overtimeH: 0 })).toBe(8);
    expect(lineHours(night)).toBe(11);
    expect(dayTotals([night])).toMatchObject({ hours: 11, overtimeH: 3, byMachine: { 7: 11 } });
    expect(shiftSplit([night]).night).toEqual({ people: 1, hours: 11, overtimePeople: 1, overtimeH: 3 });
    expect(shiftSplit([{ ...night, present: false }]).hours).toBe(0);
  });
});

describe("shiftSplit rounds the day's hours once", () => {
  it("agrees with dayTotals when both shifts end in a quarter hour", () => {
    const h = { short: 7.75, long: 7.75, overtime: 0, nightOvertime: 0 };
    const day = { present: true, shift: "S9" as const, overtimeH: 0 };
    const night = { present: true, shift: "S11" as const, overtimeH: 0 };
    const s = shiftSplit([day, day, day, night, night, night], h);
    // 23.25 + 23.25 = 46.5 — not 23.3 + 23.3 = 46.6
    expect(s.hours).toBe(46.5);
    expect(s.day.hours).toBe(23.3);
    expect(s.hours).toBe(dayTotals([day, day, day, night, night, night].map((l) => ({ ...l, dept: "Welding", workerId: 1, center: null, note: null })) as never, h).hours);
  });
});

describe("overtimeFits", () => {
  it("accepts none, the fixed period, or the figure the row already holds", () => {
    expect(overtimeFits(0, 3, undefined)).toBe(true);
    expect(overtimeFits(3, 3, undefined)).toBe(true);
    expect(overtimeFits(3.0005, 3, undefined)).toBe(true);
    expect(overtimeFits(3.002, 3, undefined)).toBe(false);
    expect(overtimeFits(2.25, 3, 2.25)).toBe(true);
    expect(overtimeFits(2.5, 3, undefined)).toBe(false);
    expect(overtimeFits(2.5, 3, 0)).toBe(false);
  });
});

describe("roundOvertime", () => {
  it("keeps the hundredth Settings keeps", () => {
    expect(roundOvertime(2.254)).toBe(2.25);
    expect(roundOvertime(2.25)).toBe(2.25);
    expect(roundOvertime(3)).toBe(3);
  });
});

describe("attendanceHours", () => {
  it("is the present × the day shift plus the overtime people × the overtime period", () => {
    expect(attendanceHours({ present: 35, overtime: 20 }, 8, 3)).toEqual({ hours: 340, overtimeHours: 60 });
    expect(attendanceHours({ present: 0, overtime: 0 }, 8, 3)).toEqual({ hours: 0, overtimeHours: 0 });
  });
});
