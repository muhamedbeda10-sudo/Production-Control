import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- the day and shift a record made now lands on, with what the rule reads ----
// The pure rule is lib/domain/recordingSlot.test.ts's. Here: what the server
// hands it — the plant's recording windows, the holidays, the days the shift
// log has someone on each shift — and that the calendar is only read while a
// record counts on the working day before.

const h = vi.hoisted(() => ({
  prisma: { shiftEntry: { groupBy: vi.fn() } },
  getSettings: vi.fn(),
  loadHolidays: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/data", () => ({ getSettings: h.getSettings }));
vi.mock("@/lib/server/loads", () => ({ loadHolidays: h.loadHolidays }));

import { getDatedSlot, getRecordingCalendar, getRecordingSlot } from "@/lib/server/recordingSlot";
import { END_OF_DAY, defaultRecordWindows } from "@/lib/domain/recordingSlot";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
/** A moment on the factory's clock in November (UTC+2). */
const cairo = (iso: string, hhmm: string) => new Date(`${iso}T${hhmm}:00+02:00`);

beforeEach(() => {
  vi.clearAllMocks();
  h.getSettings.mockResolvedValue({ recordWindows: defaultRecordWindows() });
  h.loadHolidays.mockResolvedValue([]);
  h.prisma.shiftEntry.groupBy.mockResolvedValue([]);
});

describe("getRecordingSlot", () => {
  it("in a window of the same day: today's day shift, with no calendar read", async () => {
    expect(await getRecordingSlot(cairo("2026-11-18", "10:00"))).toEqual({ dayISO: "2026-11-18", shift: "S9", date: day("2026-11-18") });
    expect(h.loadHolidays).not.toHaveBeenCalled();
    expect(h.prisma.shiftEntry.groupBy).not.toHaveBeenCalled();
  });

  it("in the morning's window: the night shift of the day before, as the Daily log stores the day", async () => {
    expect(await getRecordingSlot(cairo("2026-11-18", "08:20"))).toEqual({ dayISO: "2026-11-17", shift: "S11", date: day("2026-11-17") });
    // who was present on each shift over the last week
    expect(h.prisma.shiftEntry.groupBy).toHaveBeenCalledExactlyOnceWith({ by: ["date", "shift"], where: { date: { gte: day("2026-11-11"), lte: day("2026-11-18") }, present: true } });
  });

  it("steps back over a Friday and a holiday nobody worked nights on, and stops on one somebody did", async () => {
    // Saturday 21 Nov: Friday 20 off → Thursday 19
    expect((await getRecordingSlot(cairo("2026-11-21", "08:00"))).dayISO).toBe("2026-11-19");
    // … unless the shift log has someone on nights on that Friday
    h.prisma.shiftEntry.groupBy.mockResolvedValue([{ date: day("2026-11-20"), shift: "S11" }]);
    expect((await getRecordingSlot(cairo("2026-11-21", "08:00"))).dayISO).toBe("2026-11-20");
    // the day shift worked that Friday is not the night's
    h.prisma.shiftEntry.groupBy.mockResolvedValue([{ date: day("2026-11-20"), shift: "S9" }]);
    expect((await getRecordingSlot(cairo("2026-11-21", "08:00"))).dayISO).toBe("2026-11-19");
    h.prisma.shiftEntry.groupBy.mockResolvedValue([]);
    h.loadHolidays.mockResolvedValue([{ date: day("2026-11-17") }, { date: day("2026-11-16") }]);
    expect((await getRecordingSlot(cairo("2026-11-18", "08:00"))).dayISO).toBe("2026-11-15");
  });

  it("follows the windows the plant set", async () => {
    h.getSettings.mockResolvedValue({ recordWindows: [
      { from: "00:00", to: "07:00", shift: "S11", day: "before" }, { from: "07:00", to: "19:00", shift: "S9", day: "today" }, { from: "19:00", to: END_OF_DAY, shift: "S11", day: "today" },
    ] });
    expect(await getRecordingSlot(cairo("2026-11-18", "08:20"))).toMatchObject({ dayISO: "2026-11-18", shift: "S9" });
    // the evening is tonight's night shift, on today — no calendar to read
    expect(await getRecordingSlot(cairo("2026-11-18", "21:00"))).toMatchObject({ dayISO: "2026-11-18", shift: "S11" });
    expect(h.prisma.shiftEntry.groupBy).not.toHaveBeenCalled();
    expect(await getRecordingSlot(cairo("2026-11-18", "06:00"))).toMatchObject({ dayISO: "2026-11-17", shift: "S11" });
  });
});

describe("getDatedSlot", () => {
  it("keeps a day and a shift said outright, and sends today through the clock", async () => {
    expect(await getDatedSlot("2026-11-10", "S11", cairo("2026-11-18", "14:00"))).toEqual({ dayISO: "2026-11-10", shift: "S11", date: day("2026-11-10") });
    expect(await getDatedSlot("2026-11-10", "", cairo("2026-11-18", "14:00"))).toMatchObject({ dayISO: "2026-11-10", shift: "S9" });
    expect(await getDatedSlot("2026-11-18", "", cairo("2026-11-18", "08:00"))).toMatchObject({ dayISO: "2026-11-17", shift: "S11" });
  });
});

describe("getRecordingCalendar — what a recording page hands its chip", () => {
  it("reads the calendar whatever the hour, with the slot as the server reads it now", async () => {
    h.loadHolidays.mockResolvedValue([{ date: day("2026-11-17") }, { date: day("2026-01-01") }]);
    h.prisma.shiftEntry.groupBy.mockResolvedValue([{ date: day("2026-11-13"), shift: "S11" }, { date: day("2026-11-14"), shift: "S9" }]);
    // the afternoon: the page may stay open into the next morning
    expect(await getRecordingCalendar(cairo("2026-11-18", "15:00"))).toEqual({
      windows: defaultRecordWindows(), holidays: ["2026-11-17"], shiftDays: { S9: ["2026-11-14"], S11: ["2026-11-13"] }, slot: { dayISO: "2026-11-18", shift: "S9" },
    });
    expect(h.prisma.shiftEntry.groupBy).toHaveBeenCalledTimes(1);
  });
});
