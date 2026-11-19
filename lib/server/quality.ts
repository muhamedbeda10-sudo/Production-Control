import "server-only";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { returnsByWeek, returnsSummary, type ReturnsSummary } from "@/lib/domain/quality";
import { loadMasterOrdersOf } from "./loads";

// Quality and rework on the transformers for the Production dashboard: the
// pieces sent back upstream. The arithmetic is lib/domain/quality.ts.

export interface QualityPeriod {
  fromISO: string;
  toISO: string;
  returns: ReturnsSummary;
  /** Returns filed per week of the period (the Saturday the week starts), newest last. */
  returnsByWeek: { weekISO: string; qty: number; count: number }[];
}

const dayStart = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

export async function getQualityPeriod(fromISO: string, toISO: string): Promise<QualityPeriod> {
  const until = { gte: dayStart(fromISO), lt: dayStart(addDaysISO(toISO, 1)) };
  const [returns, orders] = await Promise.all([
    prisma.returnEntry.findMany({ where: { OR: [{ status: "open" }, { date: until }] }, select: { date: true, qty: true, reason: true, status: true, mo: true } }),
    loadMasterOrdersOf("TR"),
  ]);
  const urgent = new Set(orders.filter((o) => o.urgent && o.status === "open").map((o) => o.mo));
  const rows = returns.map((r) => ({ dateISO: toISODate(r.date), qty: r.qty, reason: r.reason, status: r.status, urgent: !!r.mo && urgent.has(r.mo) }));
  return {
    fromISO, toISO,
    returns: returnsSummary(rows, fromISO, toISO),
    returnsByWeek: returnsByWeek(rows, fromISO, toISO),
  };
}
