import { describe, it, expect } from "vitest";
import { serialToUtcMs, utcMsToSerial, calendarDate, parseISODate, dayNumber, factoryClockHHMM, factoryDayISO, factoryDaysBefore, factoryWallClockMs, factoryToday, pastDayOr, MONTH_SHORT, WEEKDAY_SHORT, factoryClock, isoOf, serialOf } from "./dates";
import { serialOfYmd } from "./rules/calendar";

describe("excel serial dates", () => {
  it("count from the one Excel epoch, 1899-12-30, as the three copies it replaced did (DEBT-15)", () => {
    const OLD = Date.UTC(1899, 11, 30); // views.ts and sheetInputs.ts; dates.ts wrote it as 25569 days before 1970
    expect(OLD).toBe(-25569 * 86_400_000);
    for (const s of [0, 1, 25569, 46211, 46366, 46211.5]) {
      expect(serialToUtcMs(s)).toBe(OLD + s * 86_400_000);
      expect(utcMsToSerial(OLD + s * 86_400_000)).toBe(Math.round(s));
    }
    expect(new Date(serialToUtcMs(46366)).toISOString()).toBe("2026-12-10T00:00:00.000Z");
    expect(utcMsToSerial(Date.UTC(2026, 11, 10, 11))).toBe(46366);
  });
  it("consecutive serials are consecutive day numbers", () => {
    const a = dayNumber(new Date(serialToUtcMs(46207)));
    const b = dayNumber(new Date(serialToUtcMs(46208)));
    expect(b - a).toBe(1);
  });
});

// The factory runs on Cairo time — UTC+3 in October 2026, UTC+2 in January.
// None of these may depend on the zone the test (or a browser) runs in.
describe("the factory clock", () => {
  it("reads a moment's time of day and day in Cairo", () => {
    expect(factoryClockHHMM(new Date("2026-10-04T05:58:00Z"))).toBe("08:58");
    expect(factoryClockHHMM(new Date("2026-01-04T05:58:00Z"))).toBe("07:58");
    // 22:30 UTC is already past midnight in Cairo
    expect(factoryClockHHMM(new Date("2026-10-04T22:30:00Z"))).toBe("01:30");
    expect(factoryDayISO(new Date("2026-10-04T22:30:00Z"))).toBe("2026-10-05");
  });

  it("counts whole factory days back, not 24-hour spans", () => {
    const now = new Date("2026-10-05T06:00:00Z"); // 09:00 on 5 Oct, Cairo
    expect(factoryDaysBefore(new Date("2026-10-04T22:30:00Z"), now)).toBe(0); // 01:30 the same day
    expect(factoryDaysBefore(new Date("2026-10-04T20:30:00Z"), now)).toBe(1); // 23:30 the day before
    expect(factoryDaysBefore(new Date("2026-09-28T06:00:00Z"), now)).toBe(7);
    // a moment ahead of now (a clock a little fast) is still today
    expect(factoryDaysBefore(new Date("2026-10-05T07:00:00Z"), now)).toBe(0);
  });

  it("writes the factory's wall clock as a UTC instant, to the minute", () => {
    expect(factoryWallClockMs(new Date("2026-10-04T05:58:41Z"))).toBe(Date.UTC(2026, 9, 4, 8, 58));
    expect(factoryWallClockMs(new Date("2026-10-04T22:30:00Z"))).toBe(Date.UTC(2026, 9, 5, 1, 30));
  });
});

describe("calendar dates", () => {
  it("parses a real day and refuses one Date.UTC would roll over", () => {
    expect(parseISODate("2026-02-28")?.toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(parseISODate("2026-02-30")).toBeNull();
    expect(parseISODate("2026-00-10")).toBeNull();
    expect(calendarDate(2028, 2, 29)?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(calendarDate(2026, 2, 29)).toBeNull();
  });
});

describe("the factory's today", () => {
  it("is the Cairo calendar day as a day-only date, even when UTC is still yesterday", () => {
    // 21:30 UTC on 25 Oct is 00:30 on 26 Oct in Cairo (UTC+3 in October)
    expect(factoryToday(new Date("2026-10-25T21:30:00Z")).toISOString()).toBe("2026-10-26T00:00:00.000Z");
    expect(factoryToday(new Date("2026-10-25T12:00:00Z")).toISOString()).toBe("2026-10-25T00:00:00.000Z");
    // 22:30 UTC on 15 Jan is 00:30 on 16 Jan in Cairo (UTC+2 in winter)
    expect(factoryToday(new Date("2026-01-15T22:30:00Z")).toISOString()).toBe("2026-01-16T00:00:00.000Z");
  });
});

describe("a monthly plan's last day and a screen's day", () => {
  it("opens the day asked when it is a real day not after today", () => {
    expect(pastDayOr("2026-12-01", "2026-12-04")).toBe("2026-12-01");
    expect(pastDayOr("2026-12-05", "2026-12-04")).toBe("2026-12-04");
    expect(pastDayOr("x", "2026-12-04")).toBe("2026-12-04");
    expect(pastDayOr(null, "2026-12-04")).toBe("2026-12-04");
  });
});

describe("the one calendar (#287)", () => {
  it("counts the engine's serial and the app's from the one epoch", () => {
    expect(serialOfYmd(2026, 11, 8)).toBe(serialOf("2026-12-08"));
    expect(serialOfYmd(2026, 12, 0)).toBe(serialOf("2026-12-31")); // Date.UTC's roll-over kept
    expect(isoOf(46364)).toBe("2026-12-08");
    expect(serialOf("2026-02-30")).toBeNull();
    expect(MONTH_SHORT[8]).toBe("Sep");
    expect(WEEKDAY_SHORT[5]).toBe("Fri");
    expect(factoryClock(new Date("2026-09-06T22:30:00Z"))).toMatchObject({ year: "2026", month: "09", day: "07", weekday: "Mon", hour: "01", minute: "30" });
  });
});
