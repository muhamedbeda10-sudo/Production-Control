"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/server/auth";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { saveAiAccess } from "@/lib/server/ai/access";
import { makeApiToken, revokeApiToken } from "@/lib/server/apiTokens";
import { serializePerms } from "@/lib/domain/permissions";
import { normalizeWhatsapp } from "@/lib/domain/whatsapp";
import { NEW_ACCOUNT_HIDDEN_TABS, hiddenFromTicked } from "@/lib/domain/tabs";
import {
  createUserSchema, deleteUserSchema, makeApiTokenSchema, resetUserPasswordSchema, revokeApiTokenSchema, setUserActiveSchema, updateUserPermsSchema,
  type UserAccessInput,
} from "@/lib/schemas/users";

// Admin → Users & Permissions: the owner's alone (ADR 0035: every action built by action(), the owner's gate).

/** The AI assistant's tick and monthly allowance from the form — undefined for a form without that section. */
function aiOf(input: UserAccessInput): { enabled: boolean; monthlyUsd: number } | undefined {
  if (input.aiForm !== "1") return undefined;
  const usd = input.aiUsd === "" ? 0 : Number(input.aiUsd);
  if (!Number.isFinite(usd) || usd < 0 || usd > 100_000) throw new UserError("Enter the AI monthly limit in dollars (empty = none).", "invalid", { aiUsd: "Dollars, from 0 (empty = none)." });
  return { enabled: input.aiEnabled, monthlyUsd: Math.round(usd * 100) / 100 };
}

async function saveAi(userId: number, ai: { enabled: boolean; monthlyUsd: number } | undefined): Promise<void> {
  if (ai) await saveAiAccess(userId, ai);
}

/** The screens left UNticked are the hidden ones. A form without the screens section leaves them as they were (undefined). */
const hiddenScreensOf = (input: UserAccessInput) => (input.tabsForm === "1" ? hiddenFromTicked(input.tabs) : undefined);

/** The WhatsApp number from the form, as kept (digits with the country code; null = none), or why it is not one. */
async function whatsappOf(input: UserAccessInput, userId: number | null): Promise<string | null> {
  let number: string | null;
  try {
    number = normalizeWhatsapp(input.whatsapp);
  } catch (e) {
    throw new UserError((e as Error).message, "invalid", { whatsapp: (e as Error).message });
  }
  // one account per number: a message from it is that person's (ADR 0064)
  const other = number ? await prisma.user.findFirst({ where: { whatsapp: number, ...(userId ? { id: { not: userId } } : {}) }, select: { name: true } }) : null;
  if (other) throw new UserError(`That WhatsApp number is already on ${other.name}'s account.`, "conflict", { whatsapp: "On another account." });
  return number;
}

async function userOf(id: number) {
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw new UserError("User not found.");
  return target;
}

export const createUser = action(createUserSchema, "owner", async (input) => {
  const { email, name, password, isAdmin } = input;
  if (await prisma.user.findUnique({ where: { email } })) throw new UserError("An account with this email already exists.", "conflict", { email: "Already taken." });
  const ai = aiOf(input);
  const whatsapp = await whatsappOf(input, null);
  const created = await prisma.user.create({
    data: { email, name, passwordHash: await hashPassword(password), isAdmin, perms: serializePerms(input.perms), hiddenTabs: hiddenScreensOf(input) ?? NEW_ACCOUNT_HIDDEN_TABS(), whatsapp },
  });
  await saveAi(created.id, ai);
  revalidatePath("/admin/users");
}, "create the account");

export const updateUserPerms = action(updateUserPermsSchema, "owner", async (input) => {
  const target = await userOf(input.id);
  // the owner's own account keeps its standing; only its subscriptions change
  const isAdmin = target.isOwner ? target.isAdmin : input.isAdmin;
  // the owner always has the assistant — nothing of theirs to save there
  const ai = target.isOwner ? undefined : aiOf(input);
  const whatsapp = await whatsappOf(input, target.id);
  await prisma.user.update({ where: { id: target.id }, data: { isAdmin, perms: serializePerms(input.perms), hiddenTabs: hiddenScreensOf(input), whatsapp } });
  await saveAi(target.id, ai);
  revalidatePath("/admin/users");
  revalidatePath("/admin/ai");
}, "save the permissions");

export const setUserActive = action(setUserActiveSchema, "owner", async ({ id, active }, { user }) => {
  const target = await userOf(id);
  if (target.id === user.id || target.isOwner) throw new UserError("The owner's account cannot be deactivated.", "forbidden");
  await prisma.user.update({ where: { id }, data: { active } });
  if (!active) await prisma.session.deleteMany({ where: { userId: id } }); // kick them out now
  revalidatePath("/admin/users");
}, "change the account");

export const deleteUser = action(deleteUserSchema, "owner", async ({ id }, { user }) => {
  const target = await userOf(id);
  if (target.id === user.id || target.isOwner) throw new UserError("The owner's account cannot be deleted.", "forbidden");
  // The assistant's log of what it did for them would go with the account (cascade) — that history keeps its
  // person, so the account is deactivated instead. Mirrors deleteWorker / deleteMachine.
  const onAi = await prisma.aiAction.count({ where: { userId: id } });
  if (onAi > 0) throw new UserError(`They are on ${onAi} assistant change(s) — deactivate the account instead of deleting it, so that history keeps its person.`);
  await prisma.user.delete({ where: { id } }); // sessions and settings go with it (cascade)
  revalidatePath("/admin/users");
}, "delete the account");

export const resetUserPassword = action(resetUserPasswordSchema, "owner", async ({ id, password }) => {
  await userOf(id);
  await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(password) } });
  await prisma.session.deleteMany({ where: { userId: id } }); // old sessions die with the old password
  revalidatePath("/admin/users");
}, "change the password");

/** A new API token for an account (ADR 0075): answers the token itself, shown once and never again. */
export const makeUserApiToken = action(makeApiTokenSchema, "owner", async ({ userId, name, days }, { user }) => {
  const { token } = await makeApiToken(user, { userId, name, days });
  revalidatePath("/admin/users");
  return token;
}, "make the API token");

export const revokeUserApiToken = action(revokeApiTokenSchema, "owner", async ({ id }) => {
  await revokeApiToken(id);
  revalidatePath("/admin/users");
}, "revoke the API token");
