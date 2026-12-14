import "server-only";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { DEFAULTS } from "@/lib/domain/constants";
import type { ShiftHoursInput } from "@/lib/schemas/settings";

// The plant's settings (the Settings row, id 1): the one write of the shift hours and the days off (ADR 0083: a change
// of the days off moves the engine's inputs stamp, its trigger), called by Plant setup's Shift hours form
// (app/admin/settings/actions.ts) and by the card through the API (ADR 0080). In Change history by its trigger.

/** The hours the plant's two shifts and the "+OT" button are worth. Every man-hour the app counts (the shift log, a
 *  machine's crew, the day's capacity) is measured with these. Night overtime left out stays as it is. */
export async function saveShiftHours({ nightOvertimeH, offDays, ...rest }: ShiftHoursInput): Promise<void> {
  const hours = { ...rest, ...(nightOvertimeH === undefined ? {} : { nightOvertimeH }), ...(offDays === undefined ? {} : { offDays }) };
  await prisma.settings.upsert({
    where: { id: 1 },
    create: { id: 1, leadCut: DEFAULTS.leadCut, leadWeld: DEFAULTS.leadWeld, capacityPerItem: DEFAULTS.capacityPerItem, dailyTarget: DEFAULTS.dailyTarget, ...hours },
    update: hours,
  });
  // the day's man-hours are recomputed as they are read, so every screen that shows them wants refreshing
  for (const p of ["/admin/plant", "/shifts"]) revalidatePath(p);
}
