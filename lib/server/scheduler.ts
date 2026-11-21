import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// The app's clock (lib/server/clock.ts: the hourly housekeeping) is ticked by
// the server's own cron (scripts/server-clock.mjs) with a secret,
// AUTOMATIONS_TICK_SECRET; without one, a page open in the app sends a tick
// now and then instead (components/AppClockTicker).

const sha256 = (s: string) => createHash("sha256").update(s).digest();

/** The tick secret the server sets (AUTOMATIONS_TICK_SECRET), when it is a usable one. */
export function envTickSecret(): string | null {
  const s = process.env.AUTOMATIONS_TICK_SECRET ?? "";
  return /^[A-Za-z0-9_-]{32,200}$/.test(s) ? s : null;
}

/** Whether a request carries the tick secret ("Authorization: Bearer …"). */
export function tickSecretOk(authorization: string | null): boolean {
  const m = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(authorization ?? "");
  const secret = envTickSecret();
  if (!m || !secret) return false;
  // compared as hashes: equal lengths, in constant time
  return timingSafeEqual(sha256(m[1]), sha256(secret));
}
