import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// The app's clock (lib/server/clock.ts: the hourly housekeeping) is ticked by
// the server's own cron (scripts/server-clock.mjs) with a secret,
// AUTOMATIONS_TICK_SECRET; without one, a page open in the app sends a tick
// now and then instead (components/AppClockTicker). Other server-to-server
// calls (n8n's hourly MTR sync: MTR_SYNC_TOKEN) are checked the same way.

const sha256 = (s: string) => createHash("sha256").update(s).digest();

/** What a usable secret looks like: 32 to 200 letters, digits, - or _. */
export const SECRET_RE = /^[A-Za-z0-9_-]{32,200}$/;

/** A server secret from the environment, when it is a usable one (32+ letters, digits, - or _). */
export function envSecret(name: string): string | null {
  const s = process.env[name] ?? "";
  return SECRET_RE.test(s) ? s : null;
}

/** Whether a sent value is this secret, compared as hashes (equal lengths, in constant time); never with no secret. */
export function secretOk(sent: string | null, secret: string | null): boolean {
  return !!sent && !!secret && timingSafeEqual(sha256(sent), sha256(secret));
}

/** Whether a request carries this secret ("Authorization: Bearer …"); never with no secret set. */
export function bearerOk(authorization: string | null, secret: string | null): boolean {
  return secretOk(/^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(authorization ?? "")?.[1] ?? null, secret);
}

/** The tick secret the server sets (AUTOMATIONS_TICK_SECRET), when it is a usable one. */
export const envTickSecret = (): string | null => envSecret("AUTOMATIONS_TICK_SECRET");

/** Whether a request carries the tick secret ("Authorization: Bearer …"). */
export const tickSecretOk = (authorization: string | null): boolean => bearerOk(authorization, envTickSecret());
