import "server-only";
import { prisma } from "@/lib/db";
import { morningAlerts, papersNudge } from "./watchAlerts";

// The app's clock: what runs on its own, ticked by the server's cron
// (scripts/server-clock.mjs, lib/server/scheduler.ts) or an open page
// (components/AppClockTicker), through app/api/automations/tick. Once an
// hour — the ticks of minute 7 — it clears what has outlived its keep.

/** How long an inbox item is kept: a read one half a year, the rest a year. */
const KEEP_READ_DAYS = 180;
const KEEP_UNREAD_DAYS = 365;
/** How long the app's events are kept. */
const KEEP_EVENTS_DAYS = 90;
/** How long a photo sent to the API is kept (an approved paper is kept with its recording). */
const KEEP_AI_FILES_DAYS = 14;

export async function runClock(now = new Date()): Promise<void> {
  // the morning alerts (lib/server/watchAlerts.ts: the first tick of their hour takes the day) beside the housekeeping
  await Promise.all([
    morningAlerts(now).catch((e) => console.error("clock: the morning alerts failed", e)),
    papersNudge(now).catch((e) => console.error("clock: the papers nudge failed", e)),
    now.getUTCMinutes() === 7 ? pruneOld(now).catch((e) => console.error("clock: housekeeping failed", e)) : null,
  ]);
}

async function pruneOld(now: Date): Promise<void> {
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  await prisma.appEvent.deleteMany({ where: { at: { lt: ago(KEEP_EVENTS_DAYS) } } });
  await prisma.aiInboxItem.deleteMany({ where: { OR: [{ readAt: { not: null }, createdAt: { lt: ago(KEEP_READ_DAYS) } }, { createdAt: { lt: ago(KEEP_UNREAD_DAYS) } }] } });
  await prisma.aiFile.deleteMany({ where: { createdAt: { lt: ago(KEEP_AI_FILES_DAYS) } } });
  // a session past its day never lets anyone in again (lib/server/auth.ts)
  await prisma.session.deleteMany({ where: { expiresAt: { lt: now } } });
}
