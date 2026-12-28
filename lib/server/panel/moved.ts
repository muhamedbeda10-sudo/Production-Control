import "server-only";
import { prisma } from "@/lib/db";
import type { ProductLine } from "@/lib/domain/lines";
import { factStagesNow } from "@/lib/server/facts";
import { keptAfter, movesOf, seenKept, seenOf, type Move } from "@/lib/tracking/movedSince";

// What moved on the orders since this person last looked (ADR 0145): their last look is kept on their account, one text
// beside their other settings, and never sent to the pages.

// `seen.orders`, before #1423, kept what the oldest recorded day showed: not read any more
const SEEN = "seen.newest";
export interface Moved { /** When the last look was. */ since: string; moves: Record<string, Move[]> }

/** The moves since the last visit, and this look kept. `seen` = the person said they have seen them. */
export async function movedOrders(userId: number, lines: readonly ProductLine[], seen: boolean): Promise<Moved | null> {
  const rows = await factStagesNow(lines), now = seenOf(rows);
  if (!rows.length) return null;
  const where = { userId_key: { userId, key: SEEN } }, row = await prisma.userPref.findUnique({ where, select: { value: true } });
  const kept = keptAfter(seenKept(row?.value), now, new Date(), seen), value = JSON.stringify(kept);
  await prisma.userPref.upsert({ where, create: { userId, key: SEEN, value }, update: { value } });
  return { since: kept.fromAt, moves: movesOf(kept.from, now) };
}
