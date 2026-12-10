"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { DEFAULTS } from "@/lib/domain/constants";
import { shiftHoursSchema } from "@/lib/schemas/settings";

// Plant-wide settings: the switches on the Settings row (id 1), which also
// carries the lead times and capacity defaults.

/** The hours the plant's two shifts and the "+OT" button are worth. Every
 *  man-hour the app counts — the shift log, a machine's crew, the day's
 *  capacity — is measured with these, so they are the planner's to set. */
export const saveShiftHours = action(shiftHoursSchema, "admin", async ({ nightOvertimeH, ...rest }) => {
  const hours = { ...rest, ...(nightOvertimeH === undefined ? {} : { nightOvertimeH }) };
  await prisma.settings.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      leadCut: DEFAULTS.leadCut,
      leadWeld: DEFAULTS.leadWeld,
      capacityPerItem: DEFAULTS.capacityPerItem,
      dailyTarget: DEFAULTS.dailyTarget,
      ...hours,
    },
    update: hours,
  });
  // the day's man-hours are recomputed as they are read, so every screen that
  // shows them wants refreshing
  for (const p of ["/admin/workers", "/shifts"]) revalidatePath(p);
}, "save the shift hours");
