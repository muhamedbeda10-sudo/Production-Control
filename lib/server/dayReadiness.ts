import "server-only";
import { isoOf } from "@/lib/domain/dates";
import { targetOn } from "@/lib/domain/rules/targets";
import { targetRows } from "@/lib/tracking/plantSettings";
import { papersOfDayOf } from "@/lib/tracking/papersNudge";
import { managementReport, reportRows } from "@/lib/tracking/managementReport";
import { reportReadiness, readinessOf, type Readiness } from "@/lib/tracking/reportReadiness";
import { dataQualityKept } from "./dataQuality";
import { noAttendanceOfDay, papersOfDay, reportFor } from "./tracking";

/** The day's checks before its figures go out (lib/tracking/reportReadiness.ts), read by the report's Checks source and
 *  by Today's Report step (#1256): the run of the day, its consistency checks, the papers and attendance expected, Data
 *  quality, the delay notes and the lines without a target. */
export async function dayReadiness(day: string, shift: "full" | "day" | "night", now: Date): Promise<Readiness> {
  const whole = await reportFor(day, "full");
  const ran = whole?.rd !== null && whole?.rd !== undefined ? isoOf(whole.rd) : null;
  const ok = !!whole?.out.result && ran === day;
  const [chips, noAtt, quality] = ok ? await Promise.all([
    papersOfDay(day).catch(() => null),
    noAttendanceOfDay(day, shift === "full" ? undefined : shift === "day" ? "Day" : "Night").catch(() => []),
    dataQualityKept(now).catch(() => null),
  ]) : [null, [], null] as const;
  const rows = ok ? reportRows(managementReport(whole!.out)) : [];
  // a line with no target valid on the day (#1011: the targets are dated)
  const targets = ok ? targetRows(whole!.inp.settings.targets) : [];
  const noTarget = [...new Set(rows.filter((r) => r.status !== "Completed" && r.sub).map((r) => r.sub.trim().toUpperCase()))].filter((l) => (targetOn(targets, { line: l }, day) ?? 0) <= 0).sort();
  const ready = reportReadiness({
    day, ranDay: ok ? day : null, failedChecks: ok ? whole!.out.result!.checks.filter((c) => !c.ok) : [],
    // a shift's report counts that shift's papers only (the other shift's chip = expected none)
    papers: chips ? papersOfDayOf(day, shift === "full" ? chips : chips.map((c) => ({ ...c, [shift === "day" ? "night" : "day"]: "none" as const }))) : null,
    noAttendance: noAtt, quality, rows, noTarget,
  });
  if (!ok || quality) return ready;
  return readinessOf([...ready.items, { level: "review", source: "Data quality", count: 1, what: "The data checks could not be read: look at every data check", href: "/reports/checks" }]);
}
