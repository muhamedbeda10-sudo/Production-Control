import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { randomBytes, scrypt, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { AsyncLocalStorage } from "node:async_hooks";
import { prisma } from "@/lib/db";
import { parsePerms, PERM_KEYS, SEALED_PERM_KEYS, ACCESS_PERM_KEYS } from "@/lib/domain/permissions";
import type { User } from "@prisma/client";
import { redirect } from "next/navigation";
import { canSeePath, hiddenWithKeys, noAccessHref } from "@/lib/domain/tabs";
import { PRODUCT_LINES, hrefWithLine, type ProductLine } from "@/lib/domain/lines";
import { NOT_SIGNED_IN } from "@/lib/domain/result";

const SESSION_COOKIE = "atc_session";
const DAY_MS = 24 * 60 * 60 * 1000;
// A session ends after 14 days unused, and 30 days after the sign-in whatever happens (audit SEC-8): each
// day it is used moves its end on, up to that cap. expiresAt holds the next end.
const SESSION_IDLE_MS = 14 * DAY_MS;
const SESSION_MAX_MS = 30 * DAY_MS;

/** When a session used now ends: 14 days on, never past 30 days after its sign-in. */
export function sessionEnd(createdAt: Date, now: Date): Date {
  return new Date(Math.min(createdAt.getTime() + SESSION_MAX_MS, now.getTime() + SESSION_IDLE_MS));
}

/** Whether a session in use should have its end moved: when that moves it a day or more (once a day at most; never
 *  again once it stands at the 30-day cap), or to bring a session from before the idle rule, which runs further than
 *  14 days ahead, under it on its first use. */
export function sessionEndDue(expiresAt: Date, createdAt: Date, now: Date): boolean {
  const next = sessionEnd(createdAt, now).getTime(), held = expiresAt.getTime();
  return next - held >= DAY_MS || held > next;
}

// ---- passwords: scrypt (built-in, no deps). Stored as salt:hash hex. ----
// Async, in Node's thread pool: a sign-in no longer stalls every other request for the
// ~30 ms the hash takes (audit SEC-2). Same parameters and format as ever, so every
// stored password still works.

const scryptAsync = promisify(scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scryptAsync(password, salt, 64)).toString("hex");
  return `${salt}:${hash}`;
}

/** The same hash, made at once: for a card's input, hashed as it is read so the password is never kept as typed
 *  (ADR 0080). */
export function hashPasswordNow(password: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

/** A stored hash as hashPassword makes it (salt:hash hex). */
export const PASSWORD_HASH_RE = /^[0-9a-f]{32}:[0-9a-f]{128}$/;

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = await scryptAsync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

// ---- sessions: random token in the cookie, sha256(token) as the DB key ----

function tokenId(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: number): Promise<void> {
  const store = await cookies();
  // a sign-in over a session still in the browser ends that one: it is not left alive behind the new one
  const before = store.get(SESSION_COOKIE)?.value;
  if (before) await prisma.session.deleteMany({ where: { id: tokenId(before) } });
  const token = randomBytes(32).toString("hex");
  const now = new Date();
  // a session past its day never lets anyone in again: a sign-in clears them (the app has no clock)
  await prisma.session.deleteMany({ where: { expiresAt: { lt: now } } }).catch(() => {});
  await prisma.session.create({ data: { id: tokenId(token), userId, expiresAt: sessionEnd(now, now) } });
  // the cookie lives to the session's last possible day; the server ends it sooner when it lies unused
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    expires: new Date(now.getTime() + SESSION_MAX_MS),
    path: "/",
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { id: tokenId(token) } });
  }
  store.delete(SESSION_COOKIE);
}

/** "Sign out everywhere": every session of this person ends, on every device, this one with it; no phone is told anything more. */
export async function destroyAllSessions(userId: number): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
  await prisma.pushDevice.deleteMany({ where: { userId } });
  (await cookies()).delete(SESSION_COOKIE);
}

/** The session's user, or null. Cached per request. */
const sessionUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { id: tokenId(token) },
    include: { user: true },
  });
  const now = new Date();
  if (!session || session.expiresAt < now || !session.user.active) return null;
  // in use: its end moves on (once a day at most), never past 30 days from the sign-in
  if (sessionEndDue(session.expiresAt, session.createdAt, now)) {
    await prisma.session.updateMany({ where: { id: session.id }, data: { expiresAt: sessionEnd(session.createdAt, now) } }).catch(() => {});
  }
  return asOwner(session.user);
});

/** The person a call from outside the browser acts for: set by the API for the account of a valid token (ADR 0076), and
 *  by the assistant for whoever asked it, while it prepares a card and saves nothing (ADR 0142); by nobody else
 *  (tests/actingAs.test.ts). */
const acting = new AsyncLocalStorage<User>();

/** Run `fn` as this person: every gate (getCurrentUser, requireCan, the tools' access) and the audit log see them, and
 *  no session cookie is read. The account is read again first: a deactivated one runs nothing. */
export async function actingAs<T>(userId: number, fn: (user: User) => Promise<T>): Promise<T | null> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.active) return null;
  const as = asOwner(user);
  return acting.run(as, () => fn(as));
}

/** The person `actingAs` runs for now, or null. */
export const actingUser = (): User | null => acting.getStore() ?? null;

/** The logged-in user (or the one a channel acts for), or null. */
export async function getCurrentUser(): Promise<User | null> {
  return acting.getStore() ?? sessionUser();
}

/** The owner holds every right: every admin gate and every access tick pass.
 *  The notification subscriptions and opt-in choices stay theirs to tick. */
function asOwner(user: User): User {
  if (!user.isOwner) return user;
  const notify = [...parsePerms(user.perms)].filter((k) => !ACCESS_PERM_KEYS.includes(k));
  return { ...user, isAdmin: true, perms: [...ACCESS_PERM_KEYS, ...notify].join(",") };
}

export function userPerms(user: User): Set<string> {
  return parsePerms(user.perms);
}

/** Admins follow their ticks like everyone else — every admin was ticked with
 *  every right when this changed, and the owner unticks what that admin does
 *  not do. A key that is not in the catalog (so cannot be ticked) stays an
 *  admin-only right. */
export function hasPerm(user: User, perm: string): boolean {
  if (PERM_KEYS.has(perm)) return userPerms(user).has(perm);
  // a sealed gate is nobody's — not even an admin's
  if (SEALED_PERM_KEYS.has(perm)) return false;
  return user.isAdmin;
}

// ---- guards for server actions: return an error string or null when allowed ----

const NOT_LOGGED_IN = NOT_SIGNED_IN;
const NO_PERMISSION = "You do not have permission for this action — ask the admin.";

export async function requirePerm(perm: string): Promise<{ user?: User; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: NOT_LOGGED_IN };
  if (!hasPerm(user, perm)) return { error: NO_PERMISSION };
  return { user };
}

/** Users & Permissions are the owner's alone — admins included out. */
export async function requireOwner(): Promise<{ user?: User; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: NOT_LOGGED_IN };
  if (!user.isOwner) return { error: "Only the owner manages users and permissions." };
  return { user };
}

export async function requireAdmin(): Promise<{ user?: User; error?: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: NOT_LOGGED_IN };
  if (!user.isAdmin) return { error: NO_PERMISSION };
  return { user };
}

// ---- the screens an account sees (lib/domain/tabs.ts) ----

/** The screens hidden from the person: switched off for them, and the tabs
 *  whose own key they lack (TAB_KEYS). */
export function hiddenTabsOf(user: User | null): Set<string> {
  return hiddenWithKeys(user?.hiddenTabs, (key) => !!user && hasPerm(user, key));
}

/** A screen this account may not open: the "No access" page names it (`?from=`) and offers the way
 *  to a screen it does see (audit LIVE-5: it was another screen shown silently under this address). */
export function denyScreen(pathname: string): never {
  redirect(noAccessHref(pathname));
}

/** First thing on every page: a screen switched off for this account opens the "No access" page. `line` is the
 *  line on screen, for a route both lines share (the Plan Tracker, painting), whose two screens are switched on
 *  and off apart: the same screen of the line this account does see opens instead. */
export async function guardTab(pathname: string, line?: ProductLine): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const hidden = hiddenTabsOf(user);
  if (canSeePath(hidden, pathname, line)) return;
  const other = line ? PRODUCT_LINES.find((l) => l !== line && canSeePath(hidden, pathname, l)) : undefined;
  if (other) redirect(hrefWithLine(pathname, other));
  denyScreen(pathname);
}
