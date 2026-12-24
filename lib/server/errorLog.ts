import "server-only";
import { createHash } from "node:crypto";
import { errorWords, sameError } from "@/lib/domain/errorWords";

/** Writes a minute at most, and of one error: a fault that repeats without end must not fill the database's connections
 *  nor leave no room for another. So `times` is a floor. */
const A_MINUTE = 60, OF_ONE = 5;
const KEPT_DAYS = 90, KEPT_ROWS = 5000;
let minute = { at: 0, n: 0, of: new Map<string, number>() };
/** Loaded with the first error, not above: what only words an error needs no database. */
let db: Promise<typeof import("@/lib/db")> | undefined;

/** An error of the server: the whole of it to the container's log, and its few words to ErrorLog, where Claude reads
 *  them after a release (ADR 0136). `place` = what the app was doing. Never throws and is never waited for: the work
 *  that failed answers as it did before. */
export function logError(place: string, e: unknown): void {
  console.error(`[${place}]`, e);
  void keep(place, e).catch(() => {}); // the database itself may be what failed: the container's log has it
}

async function keep(place: string, e: unknown): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const now = new Date();
  const at = Math.floor(now.getTime() / 60_000);
  const version = process.env.APP_VERSION ?? "";
  const w = errorWords(e);
  const mark = createHash("sha256").update(sameError(version, place, w)).digest("hex");
  if (minute.at !== at) minute = { at, n: 0, of: new Map() };
  const same = minute.of.get(mark) ?? 0;
  if (same >= OF_ONE || minute.n >= A_MINUTE) return;
  minute.of.set(mark, same + 1);
  minute.n++;
  const { prisma } = await (db ??= import("@/lib/db"));
  const row = await prisma.errorLog.upsert({
    where: { mark },
    create: { mark, version, place: place.slice(0, 160), ...w, lastAt: now },
    update: { times: { increment: 1 }, lastAt: now },
    select: { id: true, times: true },
  });
  if (row.times === 1) await prisma.errorLog.deleteMany({ where: { OR: [{ lastAt: { lt: new Date(now.getTime() - KEPT_DAYS * 86_400_000) } }, { id: { lte: row.id - KEPT_ROWS } }] } });
}
