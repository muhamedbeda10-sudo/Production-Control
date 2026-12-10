import { z } from "zod";

/** A form's field as it was typed (absent: ""), never trimmed: a password is taken as it is. */
const raw = z.preprocess((v) => (v == null ? "" : String(v)), z.string());

/** The sign-in (app/login/actions.ts): the email trimmed and lower-cased, the password as typed. */
export const loginSchema = z.object({
  email: raw.transform((e) => e.trim().toLowerCase()),
  password: raw,
}).refine((f) => f.email !== "" && f.password !== "", { error: "Enter your email and password." });
