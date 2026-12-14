import "server-only";
import { factoryDayISO, isoOf } from "@/lib/domain/dates";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { LOG_COLS } from "@/lib/tracking/engine";
import { dataQualityOf, dqLogRow, mtrRowQuality, type DataQuality } from "@/lib/tracking/dataQuality";
import { papersOfDayOf } from "@/lib/tracking/papersNudge";
import { engineQualityRun, lastWorkingDayBefore, mtrPageView, papersOfDay } from "@/lib/server/tracking";
import { bomPartsCheck } from "@/lib/server/bomPartsCheck";

// Data Quality (brief phase 4): the sources the app already judges, gathered for the one pure feed
// (lib/tracking/dataQuality.ts). Read only; taken afresh at each open, so its cutoff is the inputs in force.

export async function dataQuality(now = new Date()): Promise<DataQuality | null> {
  const run = await engineQualityRun();
  if (!run) return null;
  const lastWorkingDay = await lastWorkingDayBefore(now);
  const [chips, mtr, ...parts] = await Promise.all([
    lastWorkingDay ? papersOfDay(lastWorkingDay) : Promise.resolve(null),
    mtrPageView(null, null),
    ...PRODUCT_LINES.map((l) => bomPartsCheck(l).catch(() => null)),
  ]);
  const last = mtr.runs[0];
  return dataQualityOf({
    now: now.toISOString(), today: factoryDayISO(now), paperDay: run.paperDay, lastWorkingDay,
    papers: lastWorkingDay && chips ? papersOfDayOf(lastWorkingDay, chips) : null,
    gaps: run.out.result.papers, logChecks: run.out.result.logChecks, checks: run.out.result.checks,
    log: run.log.map((c) => dqLogRow(c, LOG_COLS, isoOf)),
    mtr: { lastRun: last ? { at: last.at, result: last.result, message: last.message } : null, readAt: mtr.readAt, ...mtrRowQuality(mtr.rows) },
    parts: Object.fromEntries(PRODUCT_LINES.map((l, i) => [l, parts[i]])),
  });
}
