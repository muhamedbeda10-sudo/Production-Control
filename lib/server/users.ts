import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { UserError } from "@/lib/server/errors";
import { apiTokenState } from "@/lib/domain/apiTokens";
import { serializePerms } from "@/lib/domain/permissions";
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
    data: { email: a.email, name: a.name, passwordHash: a.passwordHash, isAdmin: a.isAdmin, perms: serializePerms(a.perms), hiddenTabs: a.hiddenTabs ?? NEW_ACCOUNT_HIDDEN_TABS() },
  });
}

/** An account's admin standing, keys and screens (the owner's keeps its standing). */
export async function saveAccountAccess(target: User, a: AccountAccess): Promise<void> {
  const isAdmin = target.isOwner ? target.isAdmin : a.isAdmin;
  await prisma.user.update({ where: { id: target.id }, data: { isAdmin, perms: serializePerms(a.perms), hiddenTabs: a.hiddenTabs } });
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
  if (!active) await endEverywhere(id);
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
  await endEverywhere(id);
  return target;
}

/** Its sessions end and its phones are told nothing more (ADR 0149). */
async function endEverywhere(userId: number): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
  await prisma.pushDevice.deleteMany({ where: { userId } });
}

/** The accounts as Users lists them, each with its API tokens (ADR 0076), newest first and never their hashes. */
export async function accountsList(now: Date) {
  const users = await prisma.user.findMany({
    orderBy: [{ isOwner: "desc" }, { isAdmin: "desc" }, { name: "asc" }],
    select: {
      id: true, email: true, name: true, isAdmin: true, isOwner: true, perms: true, hiddenTabs: true, active: true, createdAt: true,
      apiTokens: { orderBy: { id: "desc" }, omit: { hash: true, userId: true } },
    },
  });
  return users.map(({ apiTokens, ...u }) => ({ ...u, tokens: apiTokens, apiActive: apiTokens.some((t) => apiTokenState(t, now) === "active") }));
}
