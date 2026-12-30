import { z } from "zod";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { SHIFT_NAMES, type AttSeen } from "@/lib/tracking/intake";

// The Shifts page's writes (app/records/attendanceActions.ts, app/records/noProductionActions.ts). The day, the department and
// the figures are checked by the intake's own rules after (typedAttIssue, noProductionIssue), with their sentences.

const shift = z.enum(SHIFT_NAMES, { error: "Pick the shift." });
/** A typed figure: empty is null (never 0); anything else read as a number, the intake's rules judge it. */
const figure = z.unknown().transform((v) => (v === null ? null : Number(v)));
const seenFigure = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
/** The figures the form started from (DATA-12): the save is refused when they moved since. */
const seen = z.unknown().transform((v): AttSeen | null => {
  if (v === null || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return { present: seenFigure(o.present), absent: seenFigure(o.absent), overtime: seenFigure(o.overtime) };
});

export const typedAttSchema = z.object({
  rows: z.array(z.object({
    date: z.unknown().transform(String), shift, dept: z.unknown().transform(String),
    present: figure, absent: figure, overtime: figure, was: seen.optional(),
  }), { error: "Nothing to save." })
    .min(1, { error: "Nothing to save." })
    .max(60, { error: "Too many departments in one save — reload the page." }),
});

export const noProductionSchema = z.object({ date: z.string({ error: "Pick the day." }), shift, dept: z.string({ error: "Pick the department." }).trim(), line: z.enum(["", ...PRODUCT_LINES], { error: "Pick the line, or none for the whole department." }).default(""), on: z.boolean() });
