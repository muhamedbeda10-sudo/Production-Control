import "server-only";
import { prisma } from "@/lib/db";
import { getCockpit, recordKpiSnapshot } from "@/lib/server/kpis";
import { withLine } from "@/lib/server/line";

// The app's clock: what runs on its own, ticked by the database's scheduler
// (lib/server/scheduler.ts) or an open page (components/AppClockTicker),
// through app/api/automations/tick (the address the scheduler was set up with). Once an hour — the ticks of minute 7 — it clears
// what has outlived its keep and gives the cockpit's trend its point for the day.

/** How long an inbox item is kept: a read one half a year, the rest a year. */
const KEEP_READ_DAYS = 180;
const KEEP_UNREAD_DAYS = 365;
/** How long the app's events are kept. */
const KEEP_EVENTS_DAYS = 90;
/** How long a file the assistant once made or was given is kept. */
const KEEP_AI_FILES_DAYS = 14;

export async function runClock(now = new Date()): Promise<void> {
  // the night's quarter-hour ticks never land on minute 7, and nothing here needs the night
  if (now.getUTCMinutes() !== 7) return;
  await pruneOld(now).catch((e) => console.error("clock: housekeeping failed", e));
  // the cockpit's trend gets its point for the day, opened or not
  await withLine("TR", () => getCockpit(now)).then(recordKpiSnapshot).catch((e) => console.error("kpis: snapshot failed", e));
}

async function pruneOld(now: Date): Promise<void> {
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  await prisma.appEvent.deleteMany({ where: { at: { lt: ago(KEEP_EVENTS_DAYS) } } });
  await prisma.aiInboxItem.deleteMany({ where: { OR: [{ readAt: { not: null }, createdAt: { lt: ago(KEEP_READ_DAYS) } }, { createdAt: { lt: ago(KEEP_UNREAD_DAYS) } }] } });
  await prisma.aiFile.deleteMany({ where: { createdAt: { lt: ago(KEEP_AI_FILES_DAYS) } } });
  // a session past its day never lets anyone in again (lib/server/auth.ts)
  await prisma.session.deleteMany({ where: { expiresAt: { lt: now } } });
}
