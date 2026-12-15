import "server-only";
import { prisma } from "@/lib/db";
import { DEFAULT_OFF_DAYS, DEFAULT_SHIFT_HOURS, type ShiftHours } from "@/lib/domain/shifts";
import { cache } from "react";

// request-cached: the first caller in a request pays for the query, every later one shares the row
const loadSettingsRow = cache(async () => prisma.settings.findUnique({ where: { id: 1 } }));

/** What a shift and the "+OT" button are worth — every man-hour the app
 *  counts is measured with these. */
export async function getShiftHours(): Promise<ShiftHours> {
  const s = await loadSettingsRow();
  return {
    short: s?.shiftShortH ?? DEFAULT_SHIFT_HOURS.short,
    long: s?.shiftLongH ?? DEFAULT_SHIFT_HOURS.long,
    overtime: s?.overtimeH ?? DEFAULT_SHIFT_HOURS.overtime,
    nightOvertime: s?.nightOvertimeH ?? DEFAULT_SHIFT_HOURS.nightOvertime!,
    offDays: s?.offDays ?? DEFAULT_OFF_DAYS,
  };
}
