import { z } from "zod";
import { id } from "./common";

// Shifts → machine stops (app/records/downtimeActions.ts). The fields are taken as sent — a missing one is null, which
// the stop's rules tell apart from an empty one (a form from before a field) — and judged by those rules
// (durationOf, stopTiming, stopPeriodBounds) with their own sentences.

/** A field as sent: its (first) value as text, or null when the form has no such field. */
const sent = z.preprocess((v) => {
  const one = Array.isArray(v) ? v[0] : v;
  return one == null ? null : String(one);
}, z.string().nullable());

/** The duration and the reason (a stop added or edited); `anyway`: the question the person said
 *  yes to, as asked, for a stop that looks recorded already (ADR 0133). */
const stopFields = {
  startTime: sent, endTime: sent, isOpen: sent, endDate: sent, endsNextDay: sent, hours: sent, shift: sent,
  reasonCode: sent, reason: sent, anyway: sent,
};

/** `paper`: the recording the stop was read from (#969; the API's card), shown with that paper on the Log. */
export const addDowntimeSchema = z.object({ date: sent, machineId: sent, customName: sent, customDept: sent, customCentre: sent, paper: z.preprocess((v) => (v === undefined ? null : v), sent), ...stopFields });
export const updateDowntimeSchema = z.object({ id: id("Pick the stop to edit."), before: sent, ...stopFields });
export const deleteDowntimeSchema = z.object({ id: id("Pick the stop to delete.") });

export type StopForm = { [K in keyof typeof stopFields]: string | null };
