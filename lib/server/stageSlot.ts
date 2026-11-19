import "server-only";
import { DELIVERED_STAGE } from "@/lib/domain/constants";
import { factoryToday } from "@/lib/domain/dates";
import { getRecordingSlot } from "./recordingSlot";

/** The day and shift a total typed now at `stage` counts on. Delivered is no
 *  shift's work: it lands on the factory's today with no shift (a
 *  transformer's and an LV panel's alike); every other stage takes the
 *  recording slot (lib/domain/recordingSlot.ts). */
export async function getStageSlot(stage: string): Promise<{ date: Date; shift: string | null }> {
  if (stage === DELIVERED_STAGE) return { date: factoryToday(), shift: null };
  return getRecordingSlot();
}
