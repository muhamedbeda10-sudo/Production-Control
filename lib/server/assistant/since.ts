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

/** The papers to follow the orders over, as ISO days; `asked`: the day this person got an answer last before today. */
export interface Since { asked: string | null; from: string; to: string }

/** What is new since this person asked last. It is counted from the newest day whose papers were in when they asked, that
 *  day itself in it, as its other papers may have come after; and from an earlier day when a paper of it came in since. */
export async function newSince(userId: number, now: Date): Promise<Since | null> {
  const days = await recordedDays();
  if (!days?.length) return null;
  const to = isoOf(Math.max(...days));
  const last = await prisma.assistantAsk.findFirst({ where: { talk: { userId }, state: "done", createdAt: { lt: factoryDayStart(factoryDayISO(now))! } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (!last) return { asked: null, from: to, to };
  const [held] = await prisma.$queryRaw<{ day: number | null; late: number | null }[]>`SELECT max(d) FILTER (WHERE NOT after) AS day, min(d) FILTER (WHERE after) AS late
    FROM (SELECT (cells->>0)::numeric::int AS d, coalesce("recordedAt" > ${last.createdAt}, false) AS after FROM "TrackRowLive" WHERE tab = 'log' AND jsonb_typeof(cells->0) = 'number') r`;
  const asked = factoryDayISO(last.createdAt), first = addDaysISO(to, -BACK_MOST);
  const from = [asked, to, ...[held?.day, held?.late].flatMap((d) => (d ? [isoOf(d)] : []))].sort()[0];
  return { asked, from: from < first ? first : from, to };
}

/** What the empty panel opens on. */
export interface SinceShown extends FollowCounts, Since {}
const counted = oncePerInputs(async (from: string, to: string) => {
  const f = await followedOrders(from, to, PRODUCT_LINES, "later");
  return f && followCounts(f.rows);
}, 3);

export async function movedSince(userId: number, now = new Date()): Promise<SinceShown | null> {
  const s = await newSince(userId, now), got = s && await counted(s.from, s.to);
  return got && { ...s, ...got };
}
