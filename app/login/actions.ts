"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { setTimeout as sleep } from "node:timers/promises";
import { prisma } from "@/lib/db";
import { createSession, destroyAllSessions, destroySession, getCurrentUser, verifyPassword } from "@/lib/server/auth";
import { action } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { noInput } from "@/lib/schemas/common";
import { loginSchema } from "@/lib/schemas/login";
import {
  ConcurrencyGate, LOGIN_BUSY, LOGIN_FAILURE_KEEP_MS, LOGIN_THROTTLED, LOGIN_WINDOW_MS, clientAddress, loginThrottled, trustedProxyHops,
} from "@/lib/domain/loginThrottle";

// At most a few passwords hashed at once, a few dozen waiting; a burst past that is told to wait (audit SEC-2).
const gate = new ConcurrencyGate(4, 32);
// How long a password check takes here, kept up to date: an unknown email waits as long, so both paths
// cost the same time without spending any CPU on a hash nobody has.
let checkMs = 40;

/** The sign-in: signed in, it goes to the home page (a redirect, so it answers only a refusal). */
export const loginAction = action(loginSchema, "public", async ({ email, password }): Promise<never> => {
  const h = await headers();
  // forwarding headers are only trusted where a proxy we control sets them
  const ip = clientAddress((name) => h.get(name), { trustedHops: trustedProxyHops(process.env) });
  const since = new Date(Date.now() - LOGIN_WINDOW_MS);
  // the failures are kept under the first 200 characters: counted under the same
  const failKey = email.slice(0, 200);
  // the attempt is written down BEFORE anything is counted or checked, so sign-ins fired at once each see
  // the others and no more than the allowance reach a password check (audit SEC-2); it stays as the
  // failure when the password is wrong, and goes when the login waits or the password is right
  const attempt = await prisma.loginFailure.create({ data: { email: failKey, ip }, select: { id: true } });
  const others = { at: { gte: since }, id: { not: attempt.id } };
  const [account, address] = await Promise.all([
    prisma.loginFailure.count({ where: { email: failKey, ip, ...others } }),
    prisma.loginFailure.count({ where: { ip, ...others } }),
  ]);
  const dropAttempt = () => prisma.loginFailure.deleteMany({ where: { id: attempt.id } });
  // too many wrong passwords lately: wait, before any password is checked
  if (loginThrottled({ account, address })) {
    await dropAttempt();
    throw new UserError(LOGIN_THROTTLED, "forbidden");
  }

  const user = await prisma.user.findUnique({ where: { email } });
  // same time + same message whether the email exists or not: an unknown email waits in the same gate for as long as
  // a check takes, so neither "busy" nor the gate's queue tells an account apart (audit review 10-12)
  const checked = await gate.run(async () => {
    if (!user) {
      await sleep(checkMs);
      return false;
    }
    const t = Date.now();
    const ok = await verifyPassword(password, user.passwordHash);
    checkMs = Math.round(checkMs * 0.8 + (Date.now() - t) * 0.2);
    return ok;
  });
  if (checked === null) {
    await dropAttempt();
    throw new UserError(LOGIN_BUSY, "error");
  }
  if (!user || !checked) {
    await prisma.loginFailure.deleteMany({ where: { at: { lt: new Date(Date.now() - LOGIN_FAILURE_KEEP_MS) } } });
    throw new UserError("Wrong email or password.", "auth");
  }
  if (!user.active) {
    await dropAttempt();
    throw new UserError("This account is deactivated — ask the admin.", "auth");
  }

  // signed in: this account's mistakes from here are forgiven (this attempt's row with them)
  await prisma.loginFailure.deleteMany({ where: { email: failKey, ip } });
  await createSession(user.id);
  redirect("/");
}, "sign in");

export const logoutAction = action(noInput, "public", async (): Promise<never> => {
  await destroySession();
  redirect("/login");
}, "sign out");

/** Every session of the signed-in person ends — a phone lost, a shared PC left signed in (audit SEC-8). */
export const logoutEverywhereAction = action(noInput, "public", async (): Promise<never> => {
  const user = await getCurrentUser();
  if (user) await destroyAllSessions(user.id);
  else await destroySession();
  redirect("/login");
}, "sign out everywhere")
