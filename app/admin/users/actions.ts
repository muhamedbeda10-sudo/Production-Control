"use server";

import { revalidatePath } from "next/cache";
import { hashPassword } from "@/lib/server/auth";
import { action } from "@/lib/server/action";
import { makeApiToken, revokeApiToken } from "@/lib/server/apiTokens";
import { accountOf, createAccount, deleteAccount, saveAccountAccess, setAccountActive, setAccountPassword, whatsappOf } from "@/lib/server/users";
import { hiddenFromTicked } from "@/lib/domain/tabs";
import {
  createUserSchema, deleteUserSchema, makeApiTokenSchema, resetUserPasswordSchema, revokeApiTokenSchema, setUserActiveSchema, updateUserPermsSchema,
  type UserAccessInput,
} from "@/lib/schemas/users";

// Admin → Users & Permissions: the owner's alone (ADR 0035: every action built by action(), the owner's gate). The
// writes are lib/server/users.ts, which the owner's cards through the API call too (ADR 0080).

/** The screens left UNticked are the hidden ones. A form without the screens section leaves them as they were (undefined). */
const hiddenScreensOf = (input: UserAccessInput) => (input.tabsForm === "1" ? hiddenFromTicked(input.tabs) : undefined);

const done = () => revalidatePath("/admin/users");

export const createUser = action(createUserSchema, { can: "accounts.manage" }, async (input) => {
  const { email, name, password, isAdmin, perms } = input;
  await createAccount({ email, name, passwordHash: await hashPassword(password), isAdmin, perms, hiddenTabs: hiddenScreensOf(input), whatsapp: await whatsappOf(input.whatsapp, null) });
  done();
}, "create the account");

export const updateUserPerms = action(updateUserPermsSchema, { can: "accounts.manage" }, async (input) => {
  const target = await accountOf(input.id);
  await saveAccountAccess(target, { isAdmin: input.isAdmin, perms: input.perms, hiddenTabs: hiddenScreensOf(input), whatsapp: await whatsappOf(input.whatsapp, target.id) });
  done();
}, "save the permissions");

export const setUserActive = action(setUserActiveSchema, { can: "accounts.manage" }, async ({ id, active }, { user }) => {
  await setAccountActive(user, id, active);
  done();
}, "change the account");

export const deleteUser = action(deleteUserSchema, { can: "accounts.manage" }, async ({ id }, { user }) => {
  await deleteAccount(user, id);
  done();
}, "delete the account");

export const resetUserPassword = action(resetUserPasswordSchema, { can: "accounts.manage" }, async ({ id, password }) => {
  await setAccountPassword(id, await hashPassword(password));
  done();
}, "change the password");

/** A new API token for an account (ADR 0076): answers the token itself, shown once and never again. */
export const makeUserApiToken = action(makeApiTokenSchema, { can: "accounts.manage" }, async ({ userId, name, days }, { user }) => {
  const token = await makeApiToken(user, { userId, name, days });
  done();
  return token;
}, "make the API token");

export const revokeUserApiToken = action(revokeApiTokenSchema, { can: "accounts.manage" }, async ({ id }) => {
  await revokeApiToken(id);
  done();
}, "revoke the API token");
