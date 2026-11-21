import "server-only";
import { DELIVERED_STAGE } from "@/lib/domain/constants";
import { factoryToday } from "@/lib/domain/dates";
import { getRecordingSlot } from "./recordingSlot";

/** The day a total typed now at `stage` counts on: the factory's today, with
 *  no shift — Delivered and every other stage alike (lib/domain/recordingSlot.ts). */
export async function getStageSlot(stage: string): Promise<{ date: Date; shift: string | null }> {
  if (stage === DELIVERED_STAGE) return { date: factoryToday(), shift: null };
  return getRecordingSlot();
}
