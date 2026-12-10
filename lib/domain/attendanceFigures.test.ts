import { describe, expect, it } from "vitest";
import { attendanceHours } from "./attendanceFigures";

describe("attendance figures", () => {
  it("man-hours: the present on the day shift and the overtime people's hours", () => {
    expect(attendanceHours({ present: 35, overtime: 20 }, 8, 3)).toEqual({ hours: 340, overtimeHours: 60 });
    expect(attendanceHours({ present: 0, overtime: 0 }, 8, 3)).toEqual({ hours: 0, overtimeHours: 0 });
  });
});
