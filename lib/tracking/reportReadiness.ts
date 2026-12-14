// The review before a report leaves (#784, ADR 0102): Ready, Needs review or Blocked, each finding with its count, its
// reason and the screen that corrects it. Blocked only when the file would be wrong or empty: no production on the day
// asked (never another day in its place), the engine's consistency check failed, an essential sheet could not be made.
// Everything else warns and the export goes on. No rule of its own: the findings are the engine's run, the Data quality
// feed (lib/tracking/dataQuality.ts), the day's expected papers (papersNudge.ts) and the report's own rows. Pure.

import type { DataQuality } from "./dataQuality";
import type { PapersOfDay } from "./papersNudge";
import { reasonOf, NO_REASON, type MgmtRow } from "./managementReport";
import { formatDayShort } from "@/lib/domain/format";
import { factoryClockHHMM, factoryDayISO } from "@/lib/domain/dates";
import { readinessOf, type FileDayGaps, type Readiness, type ReadinessItem } from "@/lib/domain/reportCopy";

export interface ReadinessInputs {
  /** The report day asked (ISO) and the day the run is of: they differ when the day asked has no production. */
  day: string;
  ranDay: string | null;
  /** The engine's consistency checks that failed in the run(s) the file is made of. */
  failedChecks: readonly { name: string; what: string }[];
  /** The file's sheets that could not be made: an essential one blocks, an optional one (KPIs, Extra work) warns. */
  sheetsFailed: readonly { name: string; essential: boolean }[];
  /** The file holds fewer days than its month has (the daily file's time limit). */
  partial: string | null;
  /** The report day's expected papers and the ones recorded; the department shifts with production and no attendance. */
  papers: PapersOfDay | null;
  noAttendance: readonly { dept: string; shift: string }[];
  /** The Data quality feed (the rows of the report day, the parts maps, the MTR). */
  quality: DataQuality | null;
  /** The report's MOs (their status, delay reason and recovery plan). */
  rows: readonly Pick<MgmtRow, "status" | "reason" | "action">[];
  /** Plan lines (TX, USS, PSS, MB) with open orders and no daily target in Factory settings. */
  noTarget: readonly string[];
  /** Where the report's own rows are listed (the Dashboard's orders table on the day). */
  ordersHref: string;
  /** The paper gaps of the other days the file holds (the production report's month, #785); none for a one-day file. */
  otherDays?: readonly FileDayGaps[];
}

const list = (xs: readonly string[], n = 4) => xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");

export function reportReadiness(x: ReadinessInputs): Readiness {
  const items: ReadinessItem[] = [];
  const block = (source: string, count: number, what: string, href: string | null) => items.push({ level: "blocked", source, count, what, href });
  const warn = (source: string, count: number, what: string, href: string | null) => { if (count > 0) items.push({ level: "review", source, count, what, href }); };
  const day = formatDayShort(x.day), logOfDay = `/log?day=${x.day}`, shifts = `/shifts?day=${x.day}`;

  // blocks: a file of another day, a figure that differs from itself, a sheet the report cannot go without
  if (x.ranDay !== x.day) block("Production papers", 1, `No production recorded on ${day}: the report is not made for another day in its place`, logOfDay);
  if (x.failedChecks.length) block("Reconciliation", x.failedChecks.length, `The engine's consistency check failed: ${list(x.failedChecks.map((c) => c.name))}`, "/log/quality?view=reconcile");
  for (const s of x.sheetsFailed.filter((s) => s.essential)) block("File", 1, `The ${s.name} sheet could not be made`, null);

  // warnings: what the person decides on
  for (const s of x.sheetsFailed.filter((s) => !s.essential)) warn("File", 1, `The ${s.name} sheet could not be made: the file goes without it`, null);
  if (x.partial) warn("File", 1, x.partial, null);
  if (x.papers) warn("Production papers", x.papers.missing.length, `${x.papers.missing.length} of ${x.papers.expected} expected papers of ${day} not recorded: ${list(x.papers.missing.map((m) => `${m.dept} ${m.shift}`))}`, shifts);
  warn("Attendance", x.noAttendance.length, `Production with no attendance paper (counts 0 man-hours): ${list(x.noAttendance.map((a) => `${a.dept} ${a.shift}`))}`, shifts);
  // the other days the file holds: a bad day inside the month is not hidden behind a good report day
  const others = (x.otherDays ?? []).filter((g) => g.day !== x.day);
  const sum = (gs: readonly FileDayGaps[], k: "missing" | "noAttendance") => gs.reduce((n, g) => n + g[k].length, 0);
  const short = others.filter((g) => g.missing.length), noAtt = others.filter((g) => g.noAttendance.length);
  warn("Production papers", sum(short, "missing"), `Other days in the file short of papers: ${list(short.map((g) => `${formatDayShort(g.day)} ${g.missing.length} of ${g.expected}`))}`, short[0] ? `/shifts?day=${short[0].day}` : null);
  warn("Attendance", sum(noAtt, "noAttendance"), `Other days in the file with production and no attendance paper: ${list(noAtt.map((g) => `${formatDayShort(g.day)} ${g.noAttendance.length}`))}`, noAtt[0] ? `/shifts?day=${noAtt[0].day}` : null);
  const q = x.quality;
  if (q) {
    const ofDay = q.issues.filter((i) => i.day === x.day);
    const kind = (prefix: string) => ofDay.filter((i) => i.id.startsWith(prefix));
    warn("Production papers", kind("row-not-counted:").length, `Rows of ${day} the engine could not count`, logOfDay);
    const flags = kind("paper-flag:");
    warn("Production papers", flags.length, `Rows of ${day} that look copied or carry a wrong Parts #: ${list([...new Set(flags.map((f) => f.what.split(":")[0]))])}`, logOfDay);
    const loose = kind("unallocated:");
    warn("Allocation", loose.length, `Lines with recorded rows placed on no order (pieces only, all days; the newest on ${day}): ${list(loose.map((i) => `${i.line} ${i.qty ?? 0} pcs`))}`, logOfDay);
    const maps = q.sources.find((s) => s.source === "Parts maps");
    if (maps) warn("Parts maps", maps.issues, `${maps.issues} parts-map finding${maps.issues === 1 ? "" : "s"} on the active BoMs: a part without a map is not judged complete`, maps.href ?? null);
    const mtr = q.sources.find((s) => s.source === "MTR");
    const mtrRows = q.issues.filter((i) => i.source === "MTR");
    if (mtr && ["Stale", "Critical", "Missing"].includes(mtr.health)) warn("MTR", 1, `MTR ${mtr.health.toLowerCase()}: ${mtr.note}${mtr.lastUpdate ? ` (last read ${factoryDayISO(new Date(mtr.lastUpdate))} ${factoryClockHHMM(new Date(mtr.lastUpdate))})` : ""}`, "/log/mtr");
    warn("MTR", mtrRows.filter((i) => i.severity !== "critical").length, `MTR rows to correct: ${list(mtrRows.filter((i) => i.severity !== "critical").map((i) => i.what))}`, "/log/mtr");
  }
  const delayed = x.rows.filter((r) => r.status === "Delayed");
  warn("Delay notes", delayed.filter((r) => reasonOf(r) === NO_REASON).length, `Delayed MOs with no delay reason`, x.ordersHref);
  warn("Delay notes", delayed.filter((r) => reasonOf(r) !== NO_REASON && !r.action.trim()).length, `Delayed MOs with a reason and no recovery plan`, x.ordersHref);
  warn("Targets", x.noTarget.length, `No daily target for ${list([...x.noTarget])}: its orders' target and at-risk figures are not judged`, "/admin/library?table=lineTargets");
  return readinessOf(items);
}
