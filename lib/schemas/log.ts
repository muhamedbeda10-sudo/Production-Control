import { z } from "zod";
import type { LogChange } from "@/lib/server/tracking";
import { EXTRA_KINDS } from "@/lib/tracking/extraWork";
import { SHIFT_NAMES } from "@/lib/tracking/intake";
import { PAPER_ANSWERS } from "@/lib/domain/paperAnswers";
import { text } from "./common";

// Fix / void / put back on the Log (app/records/actions.ts): every field checked here; the rules of a fixed row (the lists,
// a whole quantity above 0, a machine on Cutting…) are the server's, as for Record papers (REC-4).

const PICK = "Pick the rows to change.";
const rows = z.array(z.number().int().positive(), { error: PICK }).max(500, { error: "At most 500 rows at once." });
// a row as its page held it (#1291): compared whole, so never cut
const whole = z.string().trim().max(5000);
const anyway = rows.optional().transform((l) => l ?? []);

const fix = z.object({
  day: text(10), shift: text(120), stage: text(120), machine: text(120), fg: text(120), part: text(120),
  qty: z.number().finite().nullable().catch(null), mo: text(120), bom: text(120),
});

// an attendance row's figures (ADR 0120): whole numbers checked by the server (attFixIssue), a blank one null
const figure = z.number().finite().nullable().catch(null);
const attFix = z.object({ present: figure, absent: figure, vacation: figure, rental: figure, overtime: figure, leadman: figure, note: text(1000, "The note is longer than 1,000 characters.") });
const wasFix = z.object({ day: whole, shift: whole, stage: whole, machine: whole, fg: whole, part: whole, qty: z.number().finite().nullable(), mo: whole, bom: whole }).optional();
const wasAtt = attFix.extend({ note: whole }).optional();

export const logChangeSchema: z.ZodType<LogChange, unknown> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fix"), id: z.number({ error: PICK }).int().positive(), fix, was: wasFix, anyway }),
  z.object({ kind: z.literal("void"), ids: rows.min(1, { error: PICK }), reason: text(300).refine((r) => r.length > 0, { error: "Say why it is voided." }) }),
  z.object({ kind: z.literal("restore"), ids: rows.min(1, { error: PICK }), anyway }),
  z.object({ kind: z.literal("att"), id: z.number({ error: PICK }).int().positive(), fix: attFix, was: wasAtt, anyway }),
  z.object({ kind: z.literal("fixes"), fixes: z.array(z.object({ id: z.number().int().positive(), fix, was: wasFix }), { error: PICK }).min(1, { error: PICK }).max(500, { error: "At most 500 rows at once." }), anyway }),
  z.object({ kind: z.literal("extra"), ids: rows.min(1, { error: PICK }), to: z.enum(EXTRA_KINDS, { error: "Pick what kind of work it was." }), was: z.array(z.object({ id: z.number().int().positive(), kind: whole })).max(500).optional(), anyway }),
], { error: PICK });

export const reviewLogSchema = z.object({ change: logChangeSchema });

export const saveLogSchema = z.object({
  change: logChangeSchema,
  at: z.number({ error: "Review the change first." }).finite({ error: "Review the change first." }),
  reason: text(300),
});

/** A paper's review mark on the Log (#931): on or off. */
export const markReviewedSchema = z.object({ recording: z.number().int().positive(), on: z.boolean() });

/** A kept photo turned upright from the viewer (#930): its recording, its place there and name, the turn in degrees. */
export const turnPaperSchema = z.object({
  recording: z.number().int().positive(),
  index: z.number().int().min(0).max(200),
  name: text(300),
  turn: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)], { error: "A turn is 0, 90, 180 or 270 degrees." }),
});

/** Production rows typed on the Log (#941): a row as the Fix form has it, with its Parts #; the rules (the lists, a
 *  whole quantity above 0, a machine on Cutting…) are the server's, as for a paper's rows. */
const typedRow = z.object({
  date: text(10), shift: text(10), stage: text(120), machine: text(120), fg: text(120), part: text(120), partsNo: text(61),
  qty: z.number().finite().nullable().catch(null), mo: text(120), bom: text(120),
});
const typedRows = z.array(typedRow, { error: "Type a row first." }).min(1, { error: "Type a row first." }).max(200, { error: "At most 200 rows at once." });
export const reviewTypedSchema = z.object({ rows: typedRows });
export const saveTypedSchema = z.object({
  rows: typedRows,
  at: z.number().finite().nullable(),
  anyway: z.array(z.number().int().min(0)).max(200).optional().transform((l) => l ?? []),
  into: z.number().int().positive().nullable().optional().transform((v) => v ?? null),
});

/** Attendance rows typed on Log › Attendance as in Excel (Beda 16-12): into the paper open beside them (what the reader
 *  missed), else one typed recording of their own. */
export const addPaperAttSchema = z.object({
  recording: z.number().int().positive().nullable(),
  // the person's yes on a row the check asked about, a tick a question (ADR 0133)
  rows: z.array(z.object({ date: text(10), shift: text(10), dept: text(120), fix: attFix, anyway: z.boolean().optional(), replace: z.boolean().optional() })).min(1).max(100),
});

/** A row said right as recorded: its unusual quantity (#1257), its hard reading (#1270), its units beyond the orders (#1287). */
export const rowRightSchema = z.object({ id: z.number().int().positive(), say: z.enum(["qty", "read", "extra"]) });

export const closePhotoSchema = z.object({ id: z.number().int().positive() });

/** Data quality findings accepted as they are, with the reason, or put back on the list (#1254), named by their marks. */
const marks = z.array(z.string().min(1).max(1000), { error: "Pick the findings." }).min(1, { error: "Pick the findings." }).max(500, { error: "At most 500 findings at once." });
export const acceptFindingsSchema = z.object({ marks, reason: text(300).refine((r) => r.length > 0, { error: "Say why it stays as it is." }) });
export const putBackFindingsSchema = z.object({ marks });

/** What a person says of a paper that is not in (R025, #1326): a machine's or a department's, on a shift of a day. */
export const askAgainSchema = z.object({ day: z.iso.date({ error: "Pick the day." }), shift: z.enum(SHIFT_NAMES, { error: "Pick the shift." }), who: text(120).refine((w) => w.length > 0, { error: "Pick the machine or the department." }) });
export const answerPaperSchema = askAgainSchema.extend({ say: z.enum(PAPER_ANSWERS) });
