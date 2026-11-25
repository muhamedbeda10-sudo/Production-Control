"use server";

import { getCurrentUser } from "@/lib/server/auth";
import { dailyRightsOf, recordsAnything } from "@/lib/server/dailySheet";
import { dayRecordedRows } from "@/lib/server/importFiles";
import { parseISODate } from "@/lib/domain/dates";
import type { DayRecordedRow } from "@/lib/domain/importGuard";

/** What the Daily log already holds on the days a report or a photo is being saved on — summed by order,
 *  item and stage — so the popup says, line by line, what the day holds and what Save will add
 *  (lib/domain/importGuard.ts). For the people who record: the same figures their trackers show. */
export async function getDayRecorded(dayISOs: string[]): Promise<DayRecordedRow[]> {
  const user = await getCurrentUser();
  if (!user || !recordsAnything(dailyRightsOf(user))) return [];
  const days = (Array.isArray(dayISOs) ? dayISOs : []).map((d) => String(d)).filter((d) => parseISODate(d)).slice(0, 16);
  return dayRecordedRows(days);
}
