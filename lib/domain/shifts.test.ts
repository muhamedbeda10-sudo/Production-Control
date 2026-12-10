import { describe, expect, it } from "vitest";
import { DEPT_CENTRES, ROSTER_DEPTS, ROSTER_DEPT_LINE, isRosterDept, machineWorkCentre, SHIFTS, otherShift, shiftCodeOr, isShiftCode, attendanceHours } from "./shifts";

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

describe("who came on which shift", () => {


  it("swaps a crew's shift, and reads an unknown stored shift as days", () => {
    expect(otherShift("S9")).toBe("S11");
    expect(otherShift("S11")).toBe("S9");
    expect(shiftCodeOr("S11")).toBe("S11");
    expect(shiftCodeOr("night")).toBe("S9");
    expect(shiftCodeOr(null)).toBe("S9");
  });


});

describe("work centres", () => {

  it("counts a machine's hours at its work centre — tubes and roll blanks are cutting", () => {
    expect(machineWorkCentre("Cut", "Tubes")).toBe("Cutting");
    expect(machineWorkCentre("Cut", "Bending")).toBe("Bending");
    expect(machineWorkCentre("Painting", "Line")).toBe("Painting");
    expect(machineWorkCentre("Punching", "Line")).toBeNull();
    expect(machineWorkCentre("Cut", "SomethingNew")).toBeNull();
    expect(DEPT_CENTRES.Cut).toEqual(["Cutting", "Bending", "Fins"]);
  });
});

describe("attendanceHours", () => {
  it("is the present × the day shift plus the overtime people × the overtime period", () => {
    expect(attendanceHours({ present: 35, overtime: 20 }, 8, 3)).toEqual({ hours: 340, overtimeHours: 60 });
    expect(attendanceHours({ present: 0, overtime: 0 }, 8, 3)).toEqual({ hours: 0, overtimeHours: 0 });
  });
});
