import "server-only";
import { factoryDayISO, isoOf } from "@/lib/domain/dates";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { LOG_COLS } from "@/lib/tracking/engine";
import { dataQualityOf, dqLogRow, mtrRowQuality, type DataQuality } from "@/lib/tracking/dataQuality";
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
  const [tracker, chips, mtr, ...parts] = await Promise.all([
    engineTracker(),
    lastWorkingDay ? papersOfDay(lastWorkingDay) : Promise.resolve(null),
    mtrPageView(null, null),
    ...PRODUCT_LINES.map((l) => bomPartsCheck(l).catch(() => null)),
  ]);
  const last = mtr.runs[0], routing = routingOf(run.routing);
  // the orders' own checks and each line's Plan Tracker / Dashboard / Trace totals (the Plan Tracker's review until #716)
  const lines = tracker ? PRODUCT_LINES.map((line) => ({ line, orders: kitOrders(tracker, line, true), dash: tracker.dashboard.find((d) => d.key === (line === "TR" ? "TX" : line)) })) : [];
  return dataQualityOf({
    now: now.toISOString(), today: factoryDayISO(now), paperDay: run.paperDay, lastWorkingDay,
    papers: lastWorkingDay && chips ? papersOfDayOf(lastWorkingDay, chips) : null,
    gaps: run.out.result.papers, logChecks: run.out.result.logChecks,
    checks: [...run.out.result.checks, ...lines.flatMap(({ line, dash }) => (tracker && dash ? reconciliation(tracker, line, dash) : []))],
    orders: lines.flatMap(({ line, orders }) => orders.map((o) => ({ line, mo: o.mo, bom: o.bom, open: o.open, qty: o.qty, complete: o.complete, due: o.due, issues: o.issues }))),
    paperFlags: paperFlags(run.log, run.out.result.logChecks),
    log: run.log.map((c, i) => {
      const r = dqLogRow(c, LOG_COLS, isoOf);
      return r && { ...r, offRoute: offRouteOf(routing, { line: run.out.result.logChecks[i]?.line || null, part: r.part, partsNo: cellText(c[LOG_COLS.partsNo]), stage: r.stage, machine: cellText(c[LOG_COLS.machine]) }) };
    }),
    mtr: { lastRun: last ? { at: last.at, result: last.result, message: last.message } : null, readAt: mtr.readAt, ...mtrRowQuality(mtr.rows) },
    parts: Object.fromEntries(PRODUCT_LINES.map((l, i) => [l, parts[i]])),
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
