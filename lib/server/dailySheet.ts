import "server-only";
import type { User } from "@prisma/client";
import { hasPerm } from "@/lib/server/auth";
import { photoDeptsOf } from "@/lib/server/photoOutput";
import { DELIVERED_STAGE } from "@/lib/domain/constants";
import { ROSTER_DEPTS } from "@/lib/domain/shifts";
import { lvPermKey } from "@/lib/domain/lv";
import { shiftPermKey, trackerPermKey } from "@/lib/domain/permissions";
import { DAILY_LV_STEPS } from "@/lib/domain/attendanceFigures";

// What this person records (the photo reader's guard, app/tracker/importGuardActions.ts): each department, stage and
// shift log behind its own key. The daily report workbook's own reader and popup are gone (H5 S7).

/** What this person records: the transformer stages (Delivered included), the LV steps, and the shift logs of the
 *  departments. */
export interface DailyRights {
  tr: string[];
  lv: string[];
  attendance: string[];
}
export function dailyRightsOf(user: User | null): DailyRights {
  if (!user) return { tr: [], lv: [], attendance: [] };
  return {
    tr: [...photoDeptsOf(user, "TR"), ...(hasPerm(user, trackerPermKey(DELIVERED_STAGE)) ? [DELIVERED_STAGE] : [])],
    lv: DAILY_LV_STEPS.filter((s) => hasPerm(user, lvPermKey(s))),
    attendance: ROSTER_DEPTS.filter((d) => hasPerm(user, shiftPermKey(d))),
  };
}
export const recordsAnything = (r: DailyRights) => r.tr.length + r.lv.length + r.attendance.length > 0;
