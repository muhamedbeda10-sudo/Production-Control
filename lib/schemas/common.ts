import { z } from "zod";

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

/** A form's checkbox: on when it was ticked ("on", the browser's value) or sent as true. */
export const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

/** A file picked in a form. */
export const file = (message: string) => z.instanceof(File, { error: message });
