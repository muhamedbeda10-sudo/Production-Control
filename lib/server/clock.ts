import "server-only";
import { prisma } from "@/lib/db";
import { morningAlerts } from "./watchAlerts";

// The app's clock: what runs on its own, ticked by the server's cron
// (scripts/server-clock.mjs, lib/server/scheduler.ts) or an open page
// (components/AppClockTicker), through app/api/automations/tick. Once an
// hour — the ticks of minute 7 — it clears what has outlived its keep, and
// the chats past the owner's "keep chats for N days" when it is set.

/** How long an inbox item is kept: a read one half a year, the rest a year. */
const KEEP_READ_DAYS = 180;
const KEEP_UNREAD_DAYS = 365;
/** How long the app's events are kept. */
const KEEP_EVENTS_DAYS = 90;
/** How long a file the assistant once made or was given is kept. */
const KEEP_AI_FILES_DAYS = 14;

export async function runClock(now = new Date()): Promise<void> {
  // the morning alerts (lib/server/watchAlerts.ts: the first tick of their hour takes the day) beside the housekeeping
  await Promise.all([
    morningAlerts(now).catch((e) => console.error("clock: the morning alerts failed", e)),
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
  await pruneChats(now);
}

/** Chats deleted per hour at most: a first run after the owner sets a short keep goes over a few hours. */
const CHATS_PER_RUN = 500;

/** The owner's "keep chats for N days" (AI assistant settings): off (0) by default, and then nothing is deleted. Set,
 *  the chats untouched that long go as a person's own Delete takes them — messages, files and the ratings that quoted
 *  them; a pinned chat is kept, and what every chat cost stays in AiUsage. */
async function pruneChats(now: Date): Promise<void> {
  const s = await prisma.aiSettings.findUnique({ where: { id: 1 }, select: { chatKeepDays: true } });
  const days = s?.chatKeepDays ?? 0;
  if (days <= 0) return;
  const old = await prisma.aiConversation.findMany({
    where: { pinned: false, updatedAt: { lt: new Date(now.getTime() - days * 86_400_000) } },
    select: { id: true }, orderBy: { updatedAt: "asc" }, take: CHATS_PER_RUN,
  });
  if (old.length === 0) return;
  const ids = old.map((c) => c.id);
  await prisma.$transaction([
    prisma.aiFeedback.deleteMany({ where: { conversationId: { in: ids } } }),
    prisma.aiConversation.deleteMany({ where: { id: { in: ids }, pinned: false } }),
  ]);
}
