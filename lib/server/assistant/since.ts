import "server-only";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayISO, factoryDayStart, isoOf } from "@/lib/domain/dates";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { followCounts, type FollowCounts } from "@/lib/tracking/orderFollow";
import { prisma } from "@/lib/db";
import { followedOrders } from "@/lib/server/orderFollow";
import { oncePerInputs } from "@/lib/server/perInputs";
import { recordedDays } from "@/lib/server/tracking";

// The assistant follows the orders by itself (#1362): the day this person asked last, and what moved since. Worked out by
// the app from the pages' own reads: no question is asked of the model for it, so it costs nothing.

/** The farthest back it looks: the longest period a report reads. */
const BACK_MOST = 30;

/** The factory day of this person's last question before today; null when there is none to go back to. */
export async function askedLast(userId: number, now: Date): Promise<string | null> {
  const today = factoryDayISO(now), last = await prisma.assistantAsk.findFirst({ where: { talk: { userId }, createdAt: { lt: factoryDayStart(today)! } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const day = last && factoryDayISO(last.createdAt), first = addDaysISO(today, -BACK_MOST);
  return day && (day < first ? first : day);
}

/** What the empty panel opens on. `from`: the day it is counted from. */
export interface SinceShown extends FollowCounts { from: string; to: string }
const counted = oncePerInputs(async (from: string, to: string) => {
  const f = await followedOrders(from, to, PRODUCT_LINES);
  return f && { to: f.to, ...followCounts(f.rows) };
}, 3);

export async function movedSince(userId: number, now = new Date()): Promise<SinceShown | null> {
  const days = await recordedDays();
  if (!days?.length) return null;
  // the papers of the day he asked on may have come after he asked, so that day is in; never past the last recorded one
  const newest = isoOf(Math.max(...days)), asked = await askedLast(userId, now), from = asked && asked < newest ? asked : newest;
  const got = await counted(from, newest);
  return got && { from, ...got };
}
