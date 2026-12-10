import { describe, expect, it } from "vitest";
import { absentOf, attendanceHours, attendanceIssue, attendanceWarning, dayManpower } from "./attendanceFigures";

describe("attendance figures", () => {
  it("man-hours, the absent from the man-power, and a roster that does not add up", () => {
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
