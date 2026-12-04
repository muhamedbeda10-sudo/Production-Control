import "server-only";
import { DELIVERED_STAGE } from "@/lib/domain/constants";
import { factoryToday } from "@/lib/domain/dates";
import { getRecordingSlot } from "./recordingSlot";
import { SHIFT_REQUIRED, recordShift, recordsShift } from "@/lib/domain/recordingSlot";

/** The day a total typed now at `stage` counts on: the factory's today —
 *  Delivered and every other stage alike (lib/domain/recordingSlot.ts); the
 *  shift is the person's pick (pickedShift). */
export async function getStageSlot(stage: string): Promise<{ date: Date; shift: string | null }> {
  if (stage === DELIVERED_STAGE) return { date: factoryToday(), shift: null };
  return getRecordingSlot();
}

/** The shift a record carries: the one the person picked (S9 day | S11 night),
 *  required on every production record (spec #130); a delivery is no
 *  production and carries none. */
export function pickedShift(formData: FormData, stage: string): { shift: string | null } | { error: string } {
  if (!recordsShift(stage)) return { shift: null };
  const shift = recordShift(formData.get("shift"));
  return shift ? { shift } : { error: SHIFT_REQUIRED };
}
