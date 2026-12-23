import { describe, expect, it } from "vitest";
import { factoryWallClockMs } from "./dates";
import { downtimeHoursInRange, elapsedStopHours, stopPeriodBounds, stopRepeats, type ShiftStop } from "./downtimePeriods";
// 12:00 on the factory clock (Cairo, UTC+3 that day)
const now = new Date("2026-10-25T09:00:00Z");
const open = { date: "2026-10-23", startTime: "10:15", endTime: null, endDate: null, hours: 0, isOpen: true };
describe("open and multi-day downtime", () => {
  it("calculates open elapsed time without an invented end, including multi-day repairs", () => {
    expect(elapsedStopHours(open, now)).toBe(49.75);
    expect(stopPeriodBounds(open)?.end).toBe(Infinity);
    expect(stopPeriodBounds(open, factoryWallClockMs(now))?.end).toBe(factoryWallClockMs(now));
    expect(elapsedStopHours({ ...open, date: "2026-10-25", startTime: "13:00" }, now)).toBe(0);
  });
  it("preserves old recorded start-day bookings and duration-only rows", () => {
    const legacy = { date: "2026-10-24", startTime: "23:00", endTime: "01:00", endsNextDay: true, hours: 2 };
    expect(downtimeHoursInRange(legacy, "2026-10-24", "2026-10-24", now)).toBe(2);
    expect(downtimeHoursInRange(legacy, "2026-10-25", "2026-10-25", now)).toBe(0);
    expect(downtimeHoursInRange({ date: "2026-10-24", hours: 1.42 }, "2026-10-24", "2026-10-25", now)).toBe(1.42);
  });
  it("never gives the next day hours when the repair finished at midnight", () => {
    const closed = { ...open, isOpen: false, endDate: "2026-10-25", endTime: "00:00", hours: 37.75 };
    expect(downtimeHoursInRange(closed, "2026-10-25", "2026-10-25", now)).toBe(0);
    expect(stopPeriodBounds({ ...closed, endDate: "2026-10-22" })).toBeNull();
  });
});

describe("ADR 0133: a machine stop is recorded once", () => {
  const untimed = (date: string, shift: string | null = "Day", hours = 2): ShiftStop => ({ date, shift, hours });
  const timed = (date: string, startTime: string, endTime: string, endDate = date): ShiftStop => ({ date, hours: 1, startTime, endTime, endDate });
  it("no clock time on both: the same day and shift, whatever the hours", () => {
    expect(stopRepeats(untimed("2026-12-22"), untimed("2026-12-22"))).toBe(true);
    expect(stopRepeats(untimed("2026-12-22"), untimed("2026-12-22", "Day", 5))).toBe(true);
    expect(stopRepeats(untimed("2026-12-22"), untimed("2026-12-22", "Night"))).toBe(false);
    expect(stopRepeats(untimed("2026-12-22"), untimed("2026-12-21"))).toBe(false);
  });
  it.each([
    ["the day", timed("2026-12-22", "10:00", "11:00"), "2026-12-22", "Day"],
    ["the evening", timed("2026-12-22", "19:00", "20:00"), "2026-12-22", "Night"],
    ["02:00 is the night of the day before", timed("2026-12-22", "02:00", "03:00"), "2026-12-21", "Night"],
    ["until 07:00 is still that night", timed("2026-12-22", "06:00", "07:00"), "2026-12-21", "Night"],
  ])("a timed stop stands in the shift of its clock: %s", (_w, stop, day, shift) => {
    for (const d of ["2026-12-21", "2026-12-22"]) for (const s of ["Day", "Night"]) expect(stopRepeats(stop, untimed(d, s)), `${d} ${s}`).toBe(d === day && s === shift);
  });
  it("a timed stop meets every shift it covers, however long; an open one its start's only", () => {
    const long = timed("2026-12-20", "18:00", "08:00", "2026-12-22");
    const met = ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22"].flatMap((d) => ["Day", "Night"].filter((s) => stopRepeats(long, untimed(d, s))).map((s) => `${d.slice(-2)} ${s}`));
    expect(met).toEqual(["20 Day", "20 Night", "21 Day", "21 Night", "22 Day"]);
    const open: ShiftStop = { date: "2026-12-20", hours: 0, startTime: "18:00", isOpen: true };
    expect(stopRepeats(open, untimed("2026-12-20"))).toBe(true);
    expect(stopRepeats(open, untimed("2026-12-20", "Night"))).toBe(false);
  });
  it("an older stop with no shift is set against its day; two timed stops never ask", () => {
    const old = untimed("2026-12-22", null);
    expect(stopRepeats(old, untimed("2026-12-22", "Night"))).toBe(true);
    expect(stopRepeats(old, timed("2026-12-22", "02:00", "03:00"))).toBe(true);
    expect(stopRepeats(old, timed("2026-12-23", "10:00", "11:00"))).toBe(false);
    expect(stopRepeats(timed("2026-12-22", "10:00", "11:00"), timed("2026-12-22", "10:30", "11:30"))).toBe(false);
  });
});
