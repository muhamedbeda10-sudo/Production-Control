import { z } from "zod";
import { PLAN_IMPORT_MAX_BYTES } from "@/lib/domain/planImport";
import { lineParam } from "@/lib/domain/lines";
import { serialOf } from "@/lib/domain/dates";

// The pieces the server actions' schemas are built from (ADR 0035, #288). A schema lives in lib/schemas/<screen>.ts,
// beside the others of its screen; a message written here is a sentence for the person (it reaches the screen as the
// action's error); a piece without one falls back to "Some of what was sent is not valid…" (lib/server/action.ts).

/** An action that takes nothing. */
export const noInput = z.void();

/** A row's id: a whole number above 0 (a form's text is read as a number). */
export const id = (message: string) => z.coerce.number({ error: message }).int({ error: message }).positive({ error: message });

/** Up to `max` row ids, each a whole number above 0. */
export const ids = (max: number, message: string) => z.array(z.number().int().positive(), { error: message }).max(max, { error: message });

/** Text trimmed, at most `max` characters (longer: refused with `message`, or cut when no message is given). */
export const text = (max: number, message?: string) =>
  message ? z.string().trim().max(max, { error: message }) : z.string().transform((s) => s.trim().slice(0, max));

/** A form's text field: absent reads as "" (a FormData sends no name for an empty file input or a missing field). */
export const formText = (max: number, message?: string) => z.preprocess((v) => (v == null ? "" : v), text(max, message));

/** A form's field the person types: longer than `max` is refused, naming `what` (never cut short and saved). */
export const typed = (max: number, what: string) => formText(max, `The ${what} is longer than ${max} characters.`);

/** Whatever was sent, as text (absent: ""), untrimmed: the reader that takes it judges it. */
export const anyText = z.preprocess((v) => String(v ?? ""), z.string());

/** A calendar day as YYYY-MM-DD (a real date), refused with `message`. */
export const isoDay = (message: string) => z.string({ error: message }).refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && serialOf(s) !== null, { error: message });

/** A file picked in a form. */
export const file = (message: string) => z.instanceof(File, { error: message });

/** An Excel file picked in a form, not empty and at most 4 MB (`message` when none was picked). */
export const excelFile = (message: string) => file(message)
  .refine((f) => f.size > 0, { error: message })
  .refine((f) => f.size <= PLAN_IMPORT_MAX_BYTES, { error: "The file is larger than 4 MB." });

/** A row's id when it is there (a new row sends none; a field sent twice: its first): null otherwise. */
export const optionalId = z.preprocess((v) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 ? n : null;
}, z.number().nullable());

/** A form's field sent as JSON (absent: `absent`), read by `inner`; text that is not JSON fails as `inner` does. */
export const formJson = <T extends z.ZodType>(inner: T, absent = "") => z.preprocess((v) => {
  try {
    return JSON.parse(String(v ?? absent));
  } catch {
    return undefined;
  }
}, inner);

/** A form's field sent more than once (ticked boxes, `getAll`): every value as text (none: an empty list). */
export const formList = z.preprocess((v) => (v == null ? [] : (Array.isArray(v) ? v : [v]).map(String)), z.array(z.string()));

/** A form's tick or switch: on when its (first) value is one of `yes` ("on" by default). */
export const formTick = (...yes: string[]) => z.preprocess((v) => (yes.length ? yes : ["on"]).includes(String((Array.isArray(v) ? v[0] : v) ?? "")), z.boolean());

/** A form's field read as its first value when it is sent twice (a ticked box before its hidden default). */
export const formFirst = <T extends z.ZodType>(inner: T) => z.preprocess((v) => (Array.isArray(v) ? v[0] : v), inner);

/** A product line (TR, LV, MB) the screen sends; anything else is refused. */
export const productLine = z.unknown().transform(lineParam).refine((l) => l !== null, { error: "Pick a line." }).transform((l) => l!);
