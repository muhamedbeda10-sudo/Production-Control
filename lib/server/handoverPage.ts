import "server-only";
import { prisma } from "@/lib/db";
import { isCancelledStatus } from "@/lib/domain/closeout";
import type { ClosingWait } from "@/lib/tracking/closingFeed";
import { lateFirst, paintedNotOnMtr, type PaintedOrder } from "@/lib/tracking/paintedNotOnMtr";
import { NOT_DONE, getClosingWaits } from "./closeout";
import { lateList } from "./ordersByStation";
import { engineTracker } from "./tracking";

// The new Handover page's feed (ADR 0134): what stands painted in our area, what is finished and not logged, and how much
// of the closing log is open.

/** The orders with painted components still in our area on a day, the latest first by the one late list (R009); null
 *  while there is no tracking data. */
export async function paintedOf(day: string): Promise<{ rows: PaintedOrder[]; /** the MTR is read to this day */ mtrTo: string | null } | null> {
  const [run, late] = await Promise.all([engineTracker(day), lateList(day)]);
  if (!run || !late) return null;
  const days = new Map(late.filter((o) => o.line === "TR").map((o) => [o.mo.toUpperCase(), o.daysLate]));
  return { rows: lateFirst(paintedNotOnMtr(run.tr, (mo) => days.get(mo.toUpperCase()) ?? null)), mtrTo: run.mtrTo };
}

/** What waits on each view of the page. */
export interface HandoverCounts { give: number | null; tolog: number; logged: number }
export interface HandoverFeed { painted: PaintedOrder[] | null; mtrTo: string | null; toLog: ClosingWait[]; counts: HandoverCounts }

export async function handoverFeed(day: string): Promise<HandoverFeed> {
  const [painted, waits, open] = await Promise.all([paintedOf(day), getClosingWaits(), prisma.closeoutEntry.findMany({ where: NOT_DONE, select: { status: true } })]);
  const toLog = waits.filter((w) => w.waiting > 0);
  return {
    painted: painted?.rows ?? null, mtrTo: painted?.mtrTo ?? null, toLog,
    counts: { give: painted && painted.rows.length, tolog: toLog.length, logged: open.filter((r) => !isCancelledStatus(r.status)).length },
  };
}
