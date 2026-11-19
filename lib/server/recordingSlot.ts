import "server-only";
import { prisma } from "@/lib/db";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayISO, parseISODate, toISODate } from "@/lib/domain/dates";
import { datedSlot, looksBack, recordingSlot, type RecordWindow, type RecordingSlot, type SlotCalendar } from "@/lib/domain/recordingSlot";
import { isShiftCode, type ShiftCode } from "@/lib/domain/shifts";
import { getSettings } from "./data";
import { loadHolidays } from "./loads";

// The day and shift a production record made now counts on
// (lib/domain/recordingSlot.ts), with what the rule reads: the plant's
// recording windows (Settings), the factory's holidays, and the days the
// shift log has someone on each shift — a Friday worked takes its own records.

const dayStart = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** What the rule reads around `now`. The calendar is only read while a
 *  record counts on the working day before — `always` reads it whatever the
 *  hour, for a page that stays open into the next morning. */
export async function getSlotCalendar(now = new Date(), { always = false }: { always?: boolean } = {}): Promise<SlotCalendar & { windows: RecordWindow[] }> {
  const windows = (await getSettings()).recordWindows;
  if (!always && !looksBack(now, windows)) return { windows };
  const todayISO = factoryDayISO(now);
  const [holidays, worked] = await Promise.all([
    loadHolidays(),
    // up to today: a page left open overnight records tomorrow morning for today's shifts
    prisma.shiftEntry.groupBy({ by: ["date", "shift"], where: { date: { gte: dayStart(addDaysISO(todayISO, -7)), lte: dayStart(todayISO) }, present: true } }),
  ]);
  const shiftDays: Record<ShiftCode, Set<string>> = { S9: new Set(), S11: new Set() };
  for (const w of worked) if (isShiftCode(w.shift)) shiftDays[w.shift].add(toISODate(w.date));
  return { windows, holidays: new Set(holidays.map((h) => toISODate(h.date))), shiftDays };
}

export interface LedgerSlot extends RecordingSlot {
  /** The day as the Daily log stores it. */
  date: Date;
}

const withDate = (s: RecordingSlot): LedgerSlot => ({ ...s, date: parseISODate(s.dayISO)! });

/** The day and shift of a record made now. */
export async function getRecordingSlot(now = new Date()): Promise<LedgerSlot> {
  return withDate(recordingSlot(now, await getSlotCalendar(now)));
}

/** The day and shift of a record that names its own day — and its shift, when it says one. */
export async function getDatedSlot(dayISO: string, shift: string | null | undefined, now = new Date()): Promise<LedgerSlot> {
  return withDate(datedSlot(dayISO, shift, now, await getSlotCalendar(now)));
}

/** The rule's calendar as a recording page hands it to its chip
 *  (components/RecordingSlotChip.tsx): the windows, the last days' days off
 *  and worked shifts, and the slot as the server reads it now. */
export interface RecordingCalendar {
  windows: RecordWindow[];
  holidays: string[];
  shiftDays: Record<ShiftCode, string[]>;
  slot: RecordingSlot;
}

export async function getRecordingCalendar(now = new Date()): Promise<RecordingCalendar> {
  const cal = await getSlotCalendar(now, { always: true });
  const from = addDaysISO(factoryDayISO(now), -7);
  return {
    windows: cal.windows,
    holidays: [...(cal.holidays ?? [])].filter((d) => d >= from).sort(),
    shiftDays: { S9: [...(cal.shiftDays?.S9 ?? [])].sort(), S11: [...(cal.shiftDays?.S11 ?? [])].sort() },
    slot: recordingSlot(now, cal),
  };
}
