import { z } from "zod";
import { formList, formText, formTick, id, typed } from "./common";

// Admin → Users & Permissions (app/admin/users/actions.ts): an account's details, its keys and screens, and the
// assistant's tick and allowance. The keys and screens are judged by their own readers (serializePerms,
// hiddenFromTicked); the allowance by the action (aiOf).

export const MIN_PASSWORD = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const userId = id("Invalid user.");
/** A password as typed (never trimmed). */
const password = z.preprocess((v) => v ?? "", z.string().min(MIN_PASSWORD, { error: `Password must be at least ${MIN_PASSWORD} characters.` }).max(200, { error: "The password is longer than 200 characters." }));

/** The keys ticked, the screens ticked (`tabsForm` = the form has that section), the assistant's section
 *  (`aiForm`: its tick and the monthly allowance in dollars) and the account's WhatsApp number. */
const access = {
  isAdmin: formTick(),
  perms: formList,
  tabsForm: formText(5),
  tabs: formList,
  aiForm: formText(5),
  aiEnabled: formTick(),
  aiUsd: formText(20),
  /** The account's WhatsApp number as typed (empty = none; judged by normalizeWhatsapp, ADR 0063). */
  whatsapp: typed(40, "WhatsApp number"),
};

export const createUserSchema = z.object({
  email: typed(320, "email").transform((s) => s.toLowerCase()).pipe(z.string().regex(EMAIL_RE, { error: "Enter a valid email." })),
  name: typed(200, "name").pipe(z.string().min(1, { error: "Enter the person's name." })),
  password,
  ...access,
});
export type UserAccessInput = Pick<z.output<typeof createUserSchema>, keyof typeof access>;

export const updateUserPermsSchema = z.object({ id: userId, ...access });
export const setUserActiveSchema = z.object({ id: userId, active: formTick("true") });
export const deleteUserSchema = z.object({ id: userId });
export const resetUserPasswordSchema = z.object({ id: userId, password });
