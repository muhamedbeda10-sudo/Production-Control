import { z } from "zod";

/** Hours a shift or its overtime is worth: 0 to 24, kept to the hundredth. */
const hours = (what: string) => {
  const message = `${what} must be between 0 and 24 hours.`;
  return z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.coerce.number({ error: message }).min(0, { error: message }).max(24, { error: message }))
    .transform((n) => Math.round(n * 100) / 100);
};

/** The plant's shift hours (app/admin/settings/actions.ts): night overtime only when the form sends it. */
export const shiftHoursSchema = z.object({
  shiftShortH: hours("The day shift"),
  shiftLongH: hours("The night shift"),
  overtimeH: hours("Day overtime"),
  nightOvertimeH: hours("Night overtime").optional(),
}).superRefine((h, ctx) => {
  for (const k of ["shiftShortH", "shiftLongH"] as const) if (h[k] <= 0) ctx.addIssue({ code: "custom", message: "A shift has to be longer than nothing.", path: [k] });
});
export type ShiftHoursInput = z.output<typeof shiftHoursSchema>;
