import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/server/errors";
import { serializePerms } from "@/lib/domain/permissions";
import { normalizeWhatsapp } from "@/lib/domain/whatsapp";
import { NEW_ACCOUNT_HIDDEN_TABS } from "@/lib/domain/tabs";

// The accounts, as Admin › Users & Permissions keeps them: the one place their writes live, called by the screen's
// actions (app/admin/users/actions.ts) and by the owner's cards through the API (ADR 0080). Every write is the User
// table's (in Change history by its trigger). The owner's account keeps its standing whoever asks: it is never
// deactivated or deleted and its admin standing never changes, and nothing here sets `isOwner`.

/** An account's access as a form or a card sets it. `hiddenTabs` left out keeps the screens as they are. */
export interface AccountAccess {
  isAdmin: boolean;
  perms: Iterable<string>;
  hiddenTabs?: string;
  /** The number as kept (whatsappOf). */
  whatsapp: string | null;
}

/** The WhatsApp number as typed, as kept (digits with the country code; null = none), or why it is not one: one
 *  account per number, a message from it is that person's (ADR 0079). */
export async function whatsappOf(typed: string | null | undefined, userId: number | null): Promise<string | null> {
  let number: string | null;
  try {
    number = normalizeWhatsapp(typed ?? "");
  } catch (e) {
    throw new UserError((e as Error).message, "invalid", { whatsapp: (e as Error).message });
  }
  const other = number ? await prisma.user.findFirst({ where: { whatsapp: number, ...(userId ? { id: { not: userId } } : {}) }, select: { name: true } }) : null;
  if (other) throw new UserError(`That WhatsApp number is already on ${other.name}'s account.`, "conflict", { whatsapp: "On another account." });
  return number;
}

export async function accountOf(id: number): Promise<User> {
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw new UserError("User not found.");
  return target;
}

/** A new account (a new one sees no screen until it is given some). */
export async function createAccount(a: AccountAccess & { email: string; name: string; passwordHash: string }): Promise<User> {
  if (await prisma.user.findUnique({ where: { email: a.email } })) throw new UserError("An account with this email already exists.", "conflict", { email: "Already taken." });
  return prisma.user.create({
    data: { email: a.email, name: a.name, passwordHash: a.passwordHash, isAdmin: a.isAdmin, perms: serializePerms(a.perms), hiddenTabs: a.hiddenTabs ?? NEW_ACCOUNT_HIDDEN_TABS(), whatsapp: a.whatsapp },
  });
}

/** An account's admin standing, keys, screens and WhatsApp number (the owner's keeps its standing). */
export async function saveAccountAccess(target: User, a: AccountAccess): Promise<void> {
  const isAdmin = target.isOwner ? target.isAdmin : a.isAdmin;
  await prisma.user.update({ where: { id: target.id }, data: { isAdmin, perms: serializePerms(a.perms), hiddenTabs: a.hiddenTabs, whatsapp: a.whatsapp } });
}

/** Refuses closing the owner's account, or `by`'s own. */
export function checkClosable(by: User, target: User, what: "deactivated" | "deleted"): void {
  if (target.isOwner) throw new UserError(`The owner's account cannot be ${what}.`, "forbidden");
  if (target.id === by.id) throw new UserError(`Your own account cannot be ${what}.`, "forbidden");
}

/** Refuses deleting the owner's account, `by`'s own, or one the assistant's log names (that history keeps its person:
 *  deactivate it instead). */
export async function checkDeletable(by: User, target: User): Promise<void> {
  checkClosable(by, target, "deleted");
  const onAi = await prisma.aiAction.count({ where: { userId: target.id } });
  if (onAi > 0) throw new UserError(`They are on ${onAi} assistant change(s) — deactivate the account instead of deleting it, so that history keeps its person.`);
}

/** Opens or closes an account; a closed one is signed out now. */
export async function setAccountActive(by: User, id: number, active: boolean): Promise<User> {
  const target = await accountOf(id);
  checkClosable(by, target, "deactivated");
  await prisma.user.update({ where: { id }, data: { active } });
  if (!active) await prisma.session.deleteMany({ where: { userId: id } });
  return target;
}

/** Deletes an account (checkDeletable). */
export async function deleteAccount(by: User, id: number): Promise<User> {
  const target = await accountOf(id);
  await checkDeletable(by, target);
  await prisma.user.delete({ where: { id } }); // sessions and settings go with it (cascade)
  return target;
}

/** A new password (its hash): the account's sessions end with the old one. */
export async function setAccountPassword(id: number, passwordHash: string): Promise<User> {
  const target = await accountOf(id);
  await prisma.user.update({ where: { id }, data: { passwordHash } });
  await prisma.session.deleteMany({ where: { userId: id } });
  return target;
}
