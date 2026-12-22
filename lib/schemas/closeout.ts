import { z } from "zod";
import { formText, id } from "./common";

// The Closing log (app/handover/actions.ts): a row's fields, a merged line's rows, and a row's notes. The row's
// fields are judged by the action (validate), with their sentences.

/** A form's one-line text: its (first) value, line breaks made spaces, trimmed (absent: ""). */
const oneLine = (v: unknown) => String((Array.isArray(v) ? v[0] : v) ?? "").replace(/[\r\n]+/g, " ").trim();
const line = z.preprocess(oneLine, z.string());
const NOTE_MAX = 5000;
const note = formText(NOTE_MAX, `The note is longer than ${NOTE_MAX} characters.`);

/** The rows an action applies to: one `id`, or the `ids` of a merged line ("1,2,3", in the line's order). */
const rows = { ids: line, id: line };

/** A row's fields as the Edit form sends them; the FG-CODE only when the form carries it (null: keep the row's). */
const entry = {
  date: line, soi: line, product: line, closeoutMo: line, qty: line, status: line,
  fgCode: z.preprocess((v) => (v === undefined ? null : oneLine(v).toUpperCase()), z.string().nullable()),
};

export const updateCloseoutEntrySchema = z.object({ id: id("Invalid entry."), version: line, ...entry });
export const updateCloseoutGroupSchema = z.object({ ...rows, versions: line, ...entry });
export const setCloseoutMoSchema = z.object({ ...rows, closeoutMo: line });
export const setCloseoutStatusSchema = z.object({ ...rows, status: line });
export const closeoutRowsSchema = z.object(rows);
export const closeoutEntrySchema = z.object({ id: id("Invalid entry.") });
export const addCloseoutNoteSchema = z.object({ id: id("Invalid entry."), text: note });
export const updateCloseoutNoteSchema = z.object({ noteId: id("Invalid note."), text: note });
export const deleteCloseoutNoteSchema = z.object({ noteId: id("Invalid note.") });
export const addFromPlanTrackerSchema = z.object({ keys: line.transform((s) => s.split(",").map((k) => k.trim()).filter(Boolean)) });
