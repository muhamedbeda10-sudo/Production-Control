import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { lvCountedStage, lvUnitQty } from "@/lib/domain/meterBox";
import { ledgerItemWhere } from "./line";
import { indexLvRates, lvRateFor, LV_DEPT_STAGE, type LvRate } from "@/lib/domain/lvStd";
import { countsFor } from "@/lib/domain/productivity";
import type { RosterDept } from "@/lib/domain/shifts";
import { shiftNameOf } from "@/lib/domain/recordingSlot";

/** Request-cached: several loaders of one request price the panels. */
export const getLvRates = cache(async (): Promise<LvRate[]> => {
  const rows = await prisma.lvStdTime.findMany({ orderBy: [{ kind: "desc" }, { fg: "asc" }] });
  // the sheet's welding column stays in the table and is read by nothing: the panels are not welded
  return rows.map(({ fg, description, kind, cutH, bendH, shbH, paintH, totalH }) => ({ fg, description, kind, cutH, bendH, shbH, paintH, totalH }));
});

type LvOrderRate = { mo: string; fgCode: string | null; secItem: string | null; product: string | null; planQty: number; status: string; rate: LvRate | null; via: "fg" | "sec" | null };

/** Every panel order with the sheet row it is priced by (null when none).
 *  Request-cached on the sheet as stored: the dashboard prices the panels in
 *  several of its loaders at once. */
export function getLvOrderRates(rates?: LvRate[]): Promise<LvOrderRate[]> {
  return rates ? lvOrderRatesWith(rates) : allLvOrderRates();
}
const allLvOrderRates = cache(() => lvOrderRatesWith());

async function lvOrderRatesWith(rates?: LvRate[]): Promise<LvOrderRate[]> {
  const [list, orders] = await Promise.all([
    rates ? Promise.resolve(rates) : getLvRates(),
    prisma.masterOrder.findMany({ where: { line: "LV" }, select: { mo: true, fgCode: true, secItem: true, product: true, planQty: true, status: true }, orderBy: { mo: "asc" } }),
  ]);
  const idx = indexLvRates(list);
  return orders.map((o) => {
    const hit = lvRateFor(idx, o);
    return { ...o, rate: hit?.rate ?? null, via: hit?.via ?? null };
  });
}

/** A day's panel std-hours per roster department. */
export type LvEarned = Partial<Record<RosterDept, number>>;
/** A day's panel std-hours: all of them, and those of the records made on the day and on the night shift. */
export interface LvEarnedByShift { all: LvEarned; day: LvEarned; night: LvEarned }

/** The std-hours the panels' output earned on each of these days, per roster
 *  department — what the sheet says those panels are worth there — with the
 *  share of the records each shift made. The shot-blast crew earns its share
 *  on every panel painted. */
export async function earnedLvByShiftOnDays(dates: readonly string[]): Promise<Map<string, LvEarnedByShift>> {
  const out = new Map<string, LvEarnedByShift>();
  if (dates.length === 0) return out;
  const dayStart = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const [orders, entries] = await Promise.all([
    getLvOrderRates(),
    prisma.handoverEntry.findMany({
      where: { ...ledgerItemWhere("LV"), OR: dates.map((iso) => ({ date: { gte: dayStart(iso), lt: new Date(dayStart(iso).getTime() + 86400000) } })) },
      select: { mo: true, dept: true, item: true, qty: true, date: true, shift: true },
    }),
  ]);
  const rateOf = new Map(orders.map((o) => [o.mo, o.rate]));
  const depts = Object.keys(LV_DEPT_STAGE) as RosterDept[];
  for (const e of entries) {
    const rate = e.mo ? rateOf.get(e.mo) : null;
    if (!rate) continue;
    const iso = toISODate(e.date);
    const day = out.get(iso) ?? { all: {}, day: {}, night: {} };
    // a part pressed after its punch earns punching's hours with its press
    const stage = lvCountedStage(e.item, e.dept);
    if (!stage) continue;
    const on = shiftNameOf(e.shift);
    for (const d of depts) {
      if (!countsFor(d, stage, true)) continue;
      // a meter box part earns its share of the box's hours
      const h = rate[LV_DEPT_STAGE[d]!] * lvUnitQty(e.item, e.qty);
      day.all[d] = (day.all[d] ?? 0) + h;
      if (on) day[on][d] = (day[on][d] ?? 0) + h;
    }
    out.set(iso, day);
  }
  return out;
}

/** The std-hours the panels' output earned on each of these days, per roster department. */
export async function earnedLvOnDays(dates: readonly string[]): Promise<Map<string, LvEarned>> {
  return new Map([...(await earnedLvByShiftOnDays(dates))].map(([iso, e]) => [iso, e.all]));
}
