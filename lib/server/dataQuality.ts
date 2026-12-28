import "server-only";
import { prisma, withAuditReason } from "@/lib/db";
import { UserError } from "@/lib/server/errors";
import { factoryDayISO, isoOf } from "@/lib/domain/dates";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { LOG_COLS } from "@/lib/tracking/engine";
import { EXTRA_TAB } from "@/lib/tracking/extraWork";
import { dataQualityOf, dqLogRow, markCounts, mtrRowQuality, type DataQuality } from "@/lib/tracking/dataQuality";
import { RIGHT_SAID, rightMark, type RightSaid } from "@/lib/tracking/logReview";
import { papersOfDayOf } from "@/lib/tracking/papersNudge";
import { kitOrders, reconciliation } from "@/lib/tracking/readiness";
import { paperFlags } from "@/lib/tracking/recordingLog";
import { engineQualityRun, engineTracker, inputsStamp, lastWorkingDayBefore, mtrPageView, papersOfDay } from "@/lib/server/tracking";
import { bomPartsCheck } from "@/lib/server/bomPartsCheck";
import { offRouteOf } from "@/lib/tracking/routingCheck";
import { routingOf } from "@/lib/domain/rules/routing";
import { cellText } from "@/lib/tracking/cells";

// Data Quality (brief phase 4): the sources the app already judges, gathered for the one pure feed
// (lib/tracking/dataQuality.ts). Read only; taken afresh at each open, so its cutoff is the inputs in force.

export async function dataQuality(now = new Date()): Promise<DataQuality | null> {
  const run = await engineQualityRun();
  if (!run) return null;
  const lastWorkingDay = await lastWorkingDayBefore(now);
  const [tracker, chips, mtr, accepted, ...parts] = await Promise.all([
    engineTracker(),
    lastWorkingDay ? papersOfDay(lastWorkingDay) : Promise.resolve(null),
    mtrPageView(null, null),
    prisma.qualityAccepted.findMany({ select: { mark: true, count: true, reason: true, acceptedBy: true } }),
    ...PRODUCT_LINES.map((l) => bomPartsCheck(l).catch(() => null)),
  ]);
  const last = mtr.runs[0], routing = routingOf(run.routing);
  // the orders' own checks and each line's Plan Tracker / Dashboard / Trace totals (the Plan Tracker's review until #716)
  const lines = tracker ? PRODUCT_LINES.map((line) => ({ line, orders: kitOrders(tracker, line, true), dash: tracker.dashboard.find((d) => d.key === (line === "TR" ? "TX" : line)) })) : [];
  return dataQualityOf({
    now: now.toISOString(), today: factoryDayISO(now), paperDay: run.paperDay, lastWorkingDay,
    papers: lastWorkingDay && chips ? papersOfDayOf(lastWorkingDay, chips) : null,
    programs: tracker?.programs, gaps: run.out.result.papers, logChecks: run.out.result.logChecks,
    checks: [...run.out.result.checks, ...lines.flatMap(({ line, dash }) => (tracker && dash ? reconciliation(tracker, line, dash) : []))],
    orders: lines.flatMap(({ line, orders }) => orders.map((o) => ({ line, mo: o.mo, bom: o.bom, open: o.open, qty: o.qty, complete: o.complete, due: o.due, issues: o.issues }))),
    paperFlags: paperFlags(run.log, run.out.result.logChecks),
    log: run.log.map((c, i) => {
      const r = dqLogRow(c, LOG_COLS, isoOf);
      return r && { ...r, offRoute: offRouteOf(routing, { line: run.out.result.logChecks[i]?.line || null, part: r.part, partsNo: cellText(c[LOG_COLS.partsNo]), stage: r.stage, machine: cellText(c[LOG_COLS.machine]) }) };
    }),
    mtr: { lastRun: last ? { at: last.at, result: last.result, message: last.message } : null, readAt: mtr.readAt, ...mtrRowQuality(mtr.rows) },
    accepted, parts: Object.fromEntries(PRODUCT_LINES.map((l, i) => [l, parts[i]])),
  });
}

const KEEP_MS = 5 * 60_000;
let kept: { key: string; at: number; got: Promise<DataQuality | null> } | null = null;

/** Data Quality for the reports' checks of the day (#976): made once per inputs and factory day, kept up to five
 *  minutes (what is not an input, an MTR run that wrote nothing, waits that long), so a Dashboard open does not gather
 *  it again each minute. The Data quality screen and the API's tool read `dataQuality` afresh. */
export async function dataQualityKept(now = new Date()): Promise<DataQuality | null> {
  const key = `${await inputsStamp()}|${factoryDayISO(now)}`;
  if (kept && kept.key === key && now.getTime() - kept.at < KEEP_MS) return kept.got;
  const got = dataQuality(now);
  kept = { key, at: now.getTime(), got };
  got.catch(() => { if (kept?.got === got) kept = null; });
  return got;
}

/** Accepts findings as they are, with the reason (#1254): off the list until more of the same are found. A critical one,
 *  or one no longer on the list, refuses the whole. Returns how many findings it took. */
export async function acceptFindings(marks: readonly string[], reason: string, by: string | null, now = new Date()): Promise<number> {
  const open = (await dataQuality(now))?.issues ?? [], asked = new Set(marks), hit = open.filter((i) => asked.has(i.mark));
  if (new Set(hit.map((i) => i.mark)).size !== asked.size) throw new UserError("The list changed since it was opened: refresh the page.", "stale");
  if (hit.some((i) => i.severity === "critical")) throw new UserError("A critical finding is corrected, never accepted.");
  await withAuditReason(reason, () => prisma.$transaction([...markCounts(hit)].map(([mark, count]) => {
    const row = { count, reason, acceptedBy: by };
    return prisma.qualityAccepted.upsert({ where: { mark }, create: { mark, ...row }, update: row });
  })));
  kept = null;
  return hit.length;
}

/** A recorded row a person read again and says is right (its unusual quantity #1257, its hard reading #1270): kept with
 *  the accepted findings, so the change is audited as theirs are; another quantity on the row asks again. */
export async function sayRowRight(id: number, say: RightSaid, by: string | null): Promise<void> {
  // every origin: the row on screen by its id
  const row = await prisma.trackRow.findUnique({ where: { id }, select: { tab: true, cells: true, voidedAt: true } });
  const live = !!row && !row.voidedAt && (row.tab === "log" || (say === "read" && row.tab === EXTRA_TAB));
  const qty = live ? (row.cells as unknown[])[LOG_COLS.qty] : null;
  if (!live || (say !== "read" && typeof qty !== "number")) throw new UserError("This row changed since the page was opened: refresh it.", "stale");
  const mark = rightMark(say, { id, qty: typeof qty === "number" ? qty : null }), { reason } = RIGHT_SAID[say], kept = { count: 1, reason, acceptedBy: by };
  await withAuditReason(reason, () => prisma.qualityAccepted.upsert({ where: { mark }, create: { mark, ...kept }, update: kept }));
}

/** Puts accepted findings back on the list. Returns how many marks it took off. */
export async function putBackFindings(marks: readonly string[]): Promise<number> {
  const { count } = await prisma.qualityAccepted.deleteMany({ where: { mark: { in: [...marks] } } });
  if (!count) throw new UserError("These findings are already back on the list: refresh the page.", "stale");
  kept = null;
  return count;
}
