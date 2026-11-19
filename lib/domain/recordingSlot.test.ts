import { describe, expect, it } from "vitest";
import {
  END_OF_DAY, datedSlot, defaultRecordWindows, inClockOrder, looksBack, parseRecordWindows, recordWindowsError, recordingRule, recordingSlot, shiftNameOf,
  toRecordWindow, uncoveredStretches, windowAt, withNewWindow, workingDayBefore, type RecordWindow,
} from "./recordingSlot";

// The factory clock is Africa/Cairo: UTC+2 in November, UTC+3 in the summer.
const cairo = (iso: string, hhmm: string, offset = "+02:00") => new Date(`${iso}T${hhmm}:00${offset}`);
const win = (from: string, to: string, shift: "S9" | "S11", day: "today" | "before"): RecordWindow => ({ from, to, shift, day });

describe("recordingSlot — the plant's starting windows: the night shift's output is typed the next morning", () => {
  it("puts a record made before 10:00 on the night shift of the day before", () => {
    // Wednesday 18 Nov 2026, 08:15
    expect(recordingSlot(cairo("2026-11-18", "08:15"))).toEqual({ dayISO: "2026-11-17", shift: "S11" });
    expect(recordingSlot(cairo("2026-11-18", "09:59"))).toEqual({ dayISO: "2026-11-17", shift: "S11" });
    // the night people still on overtime, just after midnight: the day they started on
    expect(recordingSlot(cairo("2026-11-18", "00:30"))).toEqual({ dayISO: "2026-11-17", shift: "S11" });
  });

  it("puts a record made from 10:00 on, on today's day shift", () => {
    expect(recordingSlot(cairo("2026-11-18", "10:00"))).toEqual({ dayISO: "2026-11-18", shift: "S9" });
    expect(recordingSlot(cairo("2026-11-18", "15:40"))).toEqual({ dayISO: "2026-11-18", shift: "S9" });
    expect(recordingSlot(cairo("2026-11-18", "23:50"))).toEqual({ dayISO: "2026-11-18", shift: "S9" });
  });

  it("reads the factory's clock, whatever the server's", () => {
    // 07:30 UTC is 09:30 in Cairo (night); 08:00 UTC is 10:00 (day)
    expect(recordingSlot(new Date("2026-11-18T07:30:00Z")).shift).toBe("S11");
    expect(recordingSlot(new Date("2026-11-18T08:00:00Z")).shift).toBe("S9");
    // 22:30 UTC on the 17th is already 00:30 on the 18th in Cairo
    expect(recordingSlot(new Date("2026-11-17T22:30:00Z"))).toEqual({ dayISO: "2026-11-17", shift: "S11" });
    // summer time: 06:45 UTC is 09:45 in Cairo
    expect(recordingSlot(new Date("2026-07-15T06:45:00Z"))).toEqual({ dayISO: "2026-07-14", shift: "S11" });
  });

  it("steps back over a Friday nobody worked: Saturday morning records Thursday's night", () => {
    // Saturday 21 Nov 2026
    expect(recordingSlot(cairo("2026-11-21", "08:00"))).toEqual({ dayISO: "2026-11-19", shift: "S11" });
    // a Friday the shift log has someone on nights takes its own records
    expect(recordingSlot(cairo("2026-11-21", "08:00"), { shiftDays: { S11: new Set(["2026-11-20"]) } })).toEqual({ dayISO: "2026-11-20", shift: "S11" });
    // … the day shift worked that Friday does not make it the night's day
    expect(recordingSlot(cairo("2026-11-21", "08:00"), { shiftDays: { S9: new Set(["2026-11-20"]) } }).dayISO).toBe("2026-11-19");
    // Friday morning itself records Thursday's night
    expect(recordingSlot(cairo("2026-11-20", "06:30"))).toEqual({ dayISO: "2026-11-19", shift: "S11" });
  });

  it("steps back over holidays the same way", () => {
    const holidays = new Set(["2026-11-17", "2026-11-16"]);
    expect(recordingSlot(cairo("2026-11-18", "08:00"), { holidays })).toEqual({ dayISO: "2026-11-15", shift: "S11" });
    expect(recordingSlot(cairo("2026-11-18", "08:00"), { holidays, shiftDays: { S11: new Set(["2026-11-16"]) } })).toEqual({ dayISO: "2026-11-16", shift: "S11" });
    // a week of days off: the day before, rather than looking back for ever
    const week = new Set(Array.from({ length: 8 }, (_, i) => `2026-11-${String(10 + i).padStart(2, "0")}`));
    expect(workingDayBefore("2026-11-18", "S11", { holidays: week })).toBe("2026-11-17");
  });
});

describe("recordingSlot — the windows the plant sets", () => {
  // the night people record their own shift live in the evening, and the rest the next morning
  const windows = [win("00:00", "07:00", "S11", "before"), win("07:00", "19:00", "S9", "today"), win("19:00", END_OF_DAY, "S11", "today")];

  it("takes each window's shift and day", () => {
    expect(recordingSlot(cairo("2026-11-18", "06:59"), { windows })).toEqual({ dayISO: "2026-11-17", shift: "S11" });
    expect(recordingSlot(cairo("2026-11-18", "07:00"), { windows })).toEqual({ dayISO: "2026-11-18", shift: "S9" });
    expect(recordingSlot(cairo("2026-11-18", "18:59"), { windows })).toEqual({ dayISO: "2026-11-18", shift: "S9" });
    // the evening: tonight's night shift, on today
    expect(recordingSlot(cairo("2026-11-18", "21:30"), { windows })).toEqual({ dayISO: "2026-11-18", shift: "S11" });
  });

  it("can put the morning on the day shift of the working day before", () => {
    const late = [win("00:00", "08:00", "S9", "before"), win("08:00", END_OF_DAY, "S9", "today")];
    // Saturday: Friday is stepped over unless the DAY shift worked it
    expect(recordingSlot(cairo("2026-11-21", "07:30"), { windows: late })).toEqual({ dayISO: "2026-11-19", shift: "S9" });
    expect(recordingSlot(cairo("2026-11-21", "07:30"), { windows: late, shiftDays: { S9: new Set(["2026-11-20"]) } })).toEqual({ dayISO: "2026-11-20", shift: "S9" });
  });

  it("counts a time no window covers on today's day shift, until the next window", () => {
    const gappy = [win("00:00", "06:00", "S11", "before"), win("20:00", "23:00", "S11", "today")];
    expect(recordingSlot(cairo("2026-11-18", "12:00"), { windows: gappy })).toEqual({ dayISO: "2026-11-18", shift: "S9" });
    expect(recordingRule(cairo("2026-11-18", "12:00"), gappy)).toEqual({ shift: "S9", day: "today", until: "20:00" });
    expect(recordingRule(cairo("2026-11-18", "23:30"), gappy)).toEqual({ shift: "S9", day: "today", until: END_OF_DAY });
    expect(recordingRule(cairo("2026-11-18", "21:00"), gappy)).toEqual({ shift: "S11", day: "today", until: "23:00" });
    expect(uncoveredStretches(gappy)).toEqual([{ from: "06:00", to: "20:00" }, { from: "23:00", to: END_OF_DAY }]);
    expect(uncoveredStretches(windows)).toEqual([]);
  });

  it("reads the calendar only while a record counts on the working day before", () => {
    expect(looksBack(cairo("2026-11-18", "08:00"))).toBe(true);
    expect(looksBack(cairo("2026-11-18", "11:00"))).toBe(false);
    expect(looksBack(cairo("2026-11-18", "21:00"), windows)).toBe(false);
    expect(windowAt(windows, "19:00")).toEqual(windows[2]);
    expect(windowAt([win("08:00", "09:00", "S9", "today")], "09:00")).toBeNull();
  });
});

describe("the windows the plant may keep", () => {
  it("starts with two: the night's until 10:00, the day's from it on", () => {
    expect(defaultRecordWindows()).toEqual([win("00:00", "10:00", "S11", "before"), win("10:00", END_OF_DAY, "S9", "today")]);
    expect(recordWindowsError(defaultRecordWindows())).toBeNull();
  });

  it("refuses windows that are not times, run past midnight, overlap, or are too many or none", () => {
    expect(recordWindowsError(defaultRecordWindows())).toBeNull();
    expect(recordWindowsError([])).toMatch(/at least one/);
    expect(recordWindowsError([win("7", "10:00", "S9", "today")])).toMatch(/starts at a time/);
    expect(recordWindowsError([win("07:00", "25:00", "S9", "today")])).toMatch(/ends at a time/);
    expect(recordWindowsError([win("19:00", "04:00", "S11", "today")])).toMatch(/stays inside one day/);
    expect(recordWindowsError([win("10:00", "10:00", "S9", "today")])).toMatch(/ends before it starts/);
    expect(recordWindowsError([win("00:00", "10:00", "S11", "before"), win("09:30", END_OF_DAY, "S9", "today")])).toMatch(/overlap/);
    // touching windows do not overlap: an end is excluded
    expect(recordWindowsError([win("10:00", END_OF_DAY, "S9", "today"), win("00:00", "10:00", "S11", "before")])).toBeNull();
    expect(recordWindowsError(Array.from({ length: 9 }, (_, i) => win(`0${i}:00`, `0${i}:30`, "S9", "today")))).toMatch(/At most 8/);
  });

  it("reads what is stored, in clock order — and the starting windows where it is not a valid set", () => {
    const stored = [{ from: "10:00", to: "24:00", shift: "S9", day: "today", extra: 1 }, { from: "00:00", to: "10:00", shift: "S11", day: "before" }];
    expect(parseRecordWindows(stored)).toEqual(defaultRecordWindows());
    const evening = [win("19:00", END_OF_DAY, "S11", "today"), win("00:00", "19:00", "S9", "today")];
    expect(parseRecordWindows(evening)).toEqual(inClockOrder(evening));
    expect(inClockOrder(evening).map((w) => w.from)).toEqual(["00:00", "19:00"]);
    expect(parseRecordWindows(null)).toEqual(defaultRecordWindows());
    expect(parseRecordWindows("nonsense")).toEqual(defaultRecordWindows());
    expect(parseRecordWindows([{ from: "00:00", to: "10:00", shift: "S10", day: "before" }])).toEqual(defaultRecordWindows());
    expect(parseRecordWindows([{ from: "12:00", to: "10:00", shift: "S9", day: "today" }])).toEqual(defaultRecordWindows());
    // one window off a form: its own four fields, trimmed — or nothing
    expect(toRecordWindow({ from: " 07:00 ", to: "19:00", shift: "S9", day: "today", by: "x" })).toEqual(win("07:00", "19:00", "S9", "today"));
    expect([toRecordWindow(null), toRecordWindow({ from: "07:00", to: "19:00", shift: "S9", day: "yesterday" }), toRecordWindow({ from: 7, to: "19:00", shift: "S9", day: "today" })]).toEqual([null, null, null]);
  });
});

describe("withNewWindow — the form's Add a window always fits", () => {
  it("takes the first uncovered stretch, as today's day shift", () => {
    expect(withNewWindow([win("00:00", "06:00", "S11", "before"), win("20:00", "23:00", "S11", "today")]).at(-1)).toEqual(win("06:00", "20:00", "S9", "today"));
  });
  it("halves the longest window of a day fully covered, on a half hour, keeping its shift and day", () => {
    const next = withNewWindow(defaultRecordWindows());
    expect(next).toEqual([win("00:00", "10:00", "S11", "before"), win("10:00", "17:00", "S9", "today"), win("17:00", END_OF_DAY, "S9", "today")]);
    expect(recordWindowsError(next)).toBeNull();
    expect(uncoveredStretches(next)).toEqual([]);
    // 07:00–19:30 halves at 13:00, not 13:15
    expect(withNewWindow([win("00:00", "07:00", "S11", "before"), win("07:00", "19:30", "S9", "today"), win("19:30", END_OF_DAY, "S11", "today")]).at(-1)).toEqual(win("13:00", "19:30", "S9", "today"));
  });
  it("fills the rest of a day that has one short window", () => {
    expect(withNewWindow([win("00:00", "00:30", "S9", "today")])).toEqual([win("00:00", "00:30", "S9", "today"), win("00:30", END_OF_DAY, "S9", "today")]);
  });
});

describe("datedSlot — a record that names its own day", () => {
  const morning = cairo("2026-11-18", "08:15");
  const afternoon = cairo("2026-11-18", "14:00");
  it("follows the clock for today, like any record made now", () => {
    expect(datedSlot("2026-11-18", "", morning)).toEqual({ dayISO: "2026-11-17", shift: "S11" });
    expect(datedSlot("2026-11-18", null, afternoon)).toEqual({ dayISO: "2026-11-18", shift: "S9" });
    // a card opened yesterday and recorded this morning: the same night
    expect(datedSlot("2026-11-17", "", morning)).toEqual({ dayISO: "2026-11-17", shift: "S11" });
  });
  it("keeps another day as given, on the day shift unless the shift is said", () => {
    expect(datedSlot("2026-11-10", "", morning)).toEqual({ dayISO: "2026-11-10", shift: "S9" });
    expect(datedSlot("2026-11-17", undefined, afternoon)).toEqual({ dayISO: "2026-11-17", shift: "S9" });
  });
  it("lets a shift said outright stand with its day", () => {
    expect(datedSlot("2026-11-18", "S9", morning)).toEqual({ dayISO: "2026-11-18", shift: "S9" });
    expect(datedSlot("2026-11-10", "S11", afternoon)).toEqual({ dayISO: "2026-11-10", shift: "S11" });
    // anything but a shift's code is no shift said
    expect(datedSlot("2026-11-10", "night", afternoon)).toEqual({ dayISO: "2026-11-10", shift: "S9" });
  });
});

describe("shiftNameOf", () => {
  it("names the Daily log's codes, and nothing else", () => {
    expect([shiftNameOf("S9"), shiftNameOf("S11"), shiftNameOf(null), shiftNameOf(""), shiftNameOf("S10")]).toEqual(["day", "night", null, null, null]);
  });
});
