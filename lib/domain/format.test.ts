import { describe, expect, it } from "vitest";
import { durationText, formatDate, formatDateTime, formatDayShort, formatFigure, formatNumber, formatPercent, formatQty, formatWhenShort } from "./format";

const now = new Date("2026-10-06T09:00:00Z");

describe("formatDate", () => {
  it("writes a day of the current year with its weekday and no year", () => {
    expect(formatDate("2026-10-04", now)).toBe("Sun 4 Oct");
    expect(formatDate(new Date("2026-10-04T00:00:00Z"), now)).toBe("Sun 4 Oct");
  });
  it("adds the year for any other year", () => {
    expect(formatDate("2025-10-04", now)).toBe("Sat 4 Oct 2025");
  });
  it("reads empty values as a dash and leaves a malformed one as written", () => {
    expect(formatDate(null, now)).toBe("—");
    expect(formatDate("", now)).toBe("—");
    expect(formatDate("not a date", now)).toBe("not a date");
  });
});

describe("formatDateTime", () => {
  it("writes the moment on the factory clock (Cairo before 19 Dec 2026, Riyadh from it)", () => {
    expect(formatDateTime("2027-01-10T16:00:00Z", new Date("2027-01-11T00:00:00Z"))).toBe("10 Jan 19:00");
    // 05:58 UTC is 08:58 in Cairo (UTC+3 in October 2026)
    expect(formatDateTime("2026-10-04T05:58:00Z", now)).toBe("4 Oct 08:58");
  });
  it("adds the year for another year", () => {
    expect(formatDateTime("2025-01-02T10:05:00Z", now)).toBe("2 Jan 2025 12:05");
  });
  it("puts a moment after factory midnight on the factory's day", () => {
    expect(formatDateTime("2026-10-04T22:30:00Z", now)).toBe("5 Oct 01:30");
  });
});

describe("formatDayShort", () => {
  it("drops the weekday for chart axes", () => {
    expect(formatDayShort("2026-10-04", now)).toBe("4 Oct");
    expect(formatDayShort("2025-12-31", now)).toBe("31 Dec 2025");
  });
});

describe("numbers", () => {
  it("writes a fixed number of decimals with separators", () => {
    expect(formatNumber(1234.5, 2)).toBe("1,234.50");
    expect(formatNumber(3, 0)).toBe("3");
    expect(formatNumber(null)).toBe("—");
    expect(formatNumber(Number.NaN)).toBe("—");
  });
  it("writes quantities with only the decimals they need", () => {
    expect(formatQty(12)).toBe("12");
    expect(formatQty(0.5)).toBe("0.5");
    expect(formatQty(1.2345)).toBe("1.235");
  });
});

describe("durationText", () => {
  it("reads tenths under ten seconds, seconds under a minute, then minutes", () => {
    expect(durationText(820)).toBe("0.8s");
    expect(durationText(12_400)).toBe("12s");
    expect(durationText(125_000)).toBe("2m 05s");
    expect(durationText(-5)).toBe("0.0s");
    // the rounding carries into the next unit
    expect(durationText(59_600)).toBe("1m 00s");
    expect(durationText(119_600)).toBe("2m 00s");
    expect(durationText(9_960)).toBe("10s");
  });
});

describe("formatWhenShort", () => {
  // Tue 27 Oct 2026, 11:00 in Cairo (summer time, UTC+3, until the end of October)
  const now = new Date("2026-10-27T08:00:00Z");
  it("reads the time on today's factory day", () => {
    expect(formatWhenShort("2026-10-27T07:28:00Z", now)).toBe("10:28");
    // 23:30 UTC on the 26th is already the 27th in Cairo
    expect(formatWhenShort("2026-10-26T23:30:00Z", now)).toBe("02:30");
  });
  it("reads the weekday within the past week, then the day", () => {
    expect(formatWhenShort("2026-10-26T10:00:00Z", now)).toBe("Mon");
    expect(formatWhenShort("2026-10-21T10:00:00Z", now)).toBe("Wed");
    expect(formatWhenShort("2026-10-20T10:00:00Z", now)).toBe("20 Oct");
    expect(formatWhenShort("2025-12-30T10:00:00Z", now)).toBe("30 Dec 2025");
  });
  it("reads a dash for nothing or nonsense", () => {
    expect(formatWhenShort(null, now)).toBe("—");
    expect(formatWhenShort("not a date", now)).toBe("—");
  });
});

describe("formatPercent and formatFigure (#287: the screens' one percent and number)", () => {
  it("writes a share as a whole percent, rounded half up, empty as a dash or the caller's word", () => {
    expect(formatPercent(0.584)).toBe("58%");
    expect(formatPercent(0.125)).toBe("13%");
    expect(formatPercent(1.3)).toBe("130%");
    expect(formatPercent(null)).toBe("—");
    expect(formatPercent(undefined, "no capacity")).toBe("no capacity");
  });
  it("writes a figure as toLocaleString(\"en-US\") did: whole numbers with thousands, up to three decimals", () => {
    for (const n of [0, 7, 1284, 1234567, 12.5, 0.12345, -3.25]) expect(formatFigure(n)).toBe(n.toLocaleString("en-US"));
    expect(formatFigure(12.345, 1)).toBe("12.3");
  });
});
