import "server-only";
import { SHIFT_REQUIRED, recordShift, recordsShift } from "@/lib/domain/recordingSlot";

/** The shift a record carries: the one the person picked (S9 day | S11 night),
 *  required on every production record (spec #130); a delivery is no
 *  production and carries none. A refusal is the action's own answer. */
export function pickedShift(formData: FormData, stage: string): { ok: true; shift: string | null } | { ok: false; error: string } {
  if (!recordsShift(stage)) return { ok: true, shift: null };
  const shift = recordShift(formData.get("shift"));
  return shift ? { ok: true, shift } : { ok: false, error: SHIFT_REQUIRED };
}
