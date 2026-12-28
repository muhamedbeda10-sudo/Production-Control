import "server-only";
import type { User } from "@prisma/client";
import { missingOf, type MorningShown } from "@/lib/domain/notices";
import { isProductLine, type ProductLine } from "@/lib/domain/lines";
import { userCan } from "@/lib/server/access";
import { lateList } from "@/lib/server/ordersByStation";
import { sourceRead } from "@/lib/server/reports/view";
import { deptsMade } from "@/lib/server/todayPage";
import { lastWorkingDayBefore } from "@/lib/server/tracking";
import { owedShown } from "./owed";

// The morning's summary (#1430), off the reads the pages use: no model is asked and no figure is worked out here.

const LATE_FIRST = 5;

/** Null: nothing is recorded yet, or the account sees none of it. A part that cannot be read is left out, never shown as none. */
export async function morningOf(user: User, now = new Date()): Promise<MorningShown | null> {
  const got = await sourceRead("lines", {});
  if (!got) return null;
  const day = got.args.day, sees = (l: ProductLine) => userCan(user, "tracker.read", l);
  const lines = got.rows.filter((r) => typeof r.line === "string" && isProductLine(r.line) && r.none !== "yes" && sees(r.line));
  if (!lines.length) return null;
  const last = await lastWorkingDayBefore(now);
  const [made, late, orders, owed] = await Promise.all([deptsMade(day, lines.map((r) => r.line as ProductLine)), lateList(day), sourceRead("orders", {}), last ? owedShown(user.id, last) : null]);
  const mine = late?.filter((o) => sees(o.line)), bom = new Map((orders?.rows ?? []).map((r) => [String(r.mo).toUpperCase(), String(r.bom ?? "")]));
  return {
    day,
    lines: lines.map((r) => {
      const line = r.line as ProductLine, n = Number(r.madeOnDay ?? 0);
      return { line, made: n, target: Number(r.target) || null, none: n ? null : made ? made.get(line)?.find((d) => d.key === "paint")?.none ?? null : "unread" };
    }),
    late: mine ? { count: mine.length, first: mine.slice(0, LATE_FIRST).map((o) => ({ bom: bom.get(o.mo.toUpperCase()) || o.mo, mo: o.mo, line: o.line, daysLate: o.daysLate })) } : null,
    owed: owed && { day: owed.day, missing: missingOf(owed) },
  };
}
