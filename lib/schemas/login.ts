import { z } from "zod";
import { anyText as raw } from "./common";

/** The sign-in (app/login/actions.ts): the email trimmed and lower-cased, the password as typed (never trimmed). */
export const loginSchema = z.object({
  email: raw.transform((e) => e.trim().toLowerCase()),
  password: raw,
}).refine((f) => f.email !== "" && f.password !== "", { error: "Enter your email and password." });
