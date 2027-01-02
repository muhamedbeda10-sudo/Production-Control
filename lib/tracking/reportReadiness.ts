// The checks of a report day (#784; on the report's own tab since #802, ADR 0107): Ready, Needs review or Blocked, each
// finding with its count, its reason and the screen that corrects it. Blocked only when the figures would be wrong or
// empty: no production on the day asked (never another day in its place) or the engine's consistency check failed.
// Everything else warns and the export goes on. No rule of its own: the findings are the engine's run, the Data quality
// feed (lib/tracking/dataQuality.ts), the day's expected papers (papersNudge.ts) and the day's orders. Pure.

import { handoverHref, machinesHref } from "@/lib/domain/links";
import type { DataQuality } from "./dataQuality";
import type { PapersOfDay } from "./papersNudge";
import { reasonOf, NO_REASON, type MgmtRow } from "./managementReport";
import { formatDayShort, formatQty } from "@/lib/domain/format";
import { factoryClockHHMM, factoryDayISO } from "@/lib/domain/dates";

export const READINESS = ["Ready", "Needs review", "Blocked"] as const;
export type ReadinessStatus = (typeof READINESS)[number];
/** One thing found: a block or a warning, how many, why, and where its rows are corrected; `say` = the same in the Report page's words. */
export interface ReadinessItem { level: "blocked" | "review"; source: string; count: number; what: string; href: string | null; say?: ReadinessWords }
/** A check as the Report page lists it: a title, a line under it, what its link does. */
export interface ReadinessWords { title: string; detail: string; go: string }
export interface Readiness { status: ReadinessStatus; items: ReadinessItem[] }

/** The verdict of a list of items: Blocked when one blocks, Needs review when one warns, else Ready. */
export function readinessOf(items: ReadinessItem[]): Readiness {
  const sorted = [...items].sort((a, b) => (a.level === b.level ? 0 : a.level === "blocked" ? -1 : 1));
  return { status: sorted.some((i) => i.level === "blocked") ? "Blocked" : sorted.length ? "Needs review" : "Ready", items: sorted };
}

export interface ReadinessInputs {
  /** The report day asked (ISO) and the day the run is of: they differ when the day asked has no production. */
  day: string;
  ranDay: string | null;
  /** The engine's consistency checks that failed in the day's run. */
  failedChecks: readonly { name: string; what: string }[];
  /** The report day's expected papers and the ones recorded; the department shifts with production and no attendance. */
  papers: PapersOfDay | null;
  /** The machines that usually work a shift and wrote nothing on it (R025). */
  machines?: readonly { machine: string; shift: string }[];
  noAttendance: readonly { dept: string; shift: string }[];
  /** The Data quality feed (the rows of the report day, the parts maps, the MTR). */
  quality: DataQuality | null;
  /** The report's MOs (their status, delay reason and recovery plan). */
  rows: readonly Pick<MgmtRow, "status" | "reason" | "action">[];
  /** Plan lines (TX, USS, PSS, MB) with open orders and no daily target in Factory settings. */
  noTarget: readonly string[];
}

const list = (xs: readonly string[], n = 4) => xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");

export function reportReadiness(x: ReadinessInputs): Readiness {
  const items: ReadinessItem[] = [];
  const block = (source: string, count: number, what: string, href: string | null, say: ReadinessWords) => items.push({ level: "blocked", source, count, what, href, say });
  const warn = (source: string, count: number, what: string, href: string | null, say: ReadinessWords) => { if (count > 0) items.push({ level: "review", source, count, what, href, say }); };
  const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const day = formatDayShort(x.day), logOfDay = `/records?day=${x.day}`, shifts = `/records?view=attendance&day=${x.day}`;
  // a delayed MO's note is typed on Orders › Delay notes (#1006): every delayed MO is a row there, with or without its note
  const delays = "/orders/delays";

  // blocks: figures of another day, a figure that differs from itself
  if (x.ranDay !== x.day) block("Production papers", 1, `No production recorded on ${day}: the report is not made for another day in its place`, logOfDay,
    { title: `No paper of ${day} is in`, detail: "The report is not made from another day in its place", go: "See the papers" });
  if (x.failedChecks.length) block("Reconciliation", x.failedChecks.length, `The engine's consistency check failed: ${list(x.failedChecks.map((c) => c.name))}`, "/reports/checks?view=reconcile",
    { title: "Two figures of the same thing differ", detail: list(x.failedChecks.map((c) => c.name)), go: "See the check" });

  // warnings: what the person decides on
  if (x.papers) warn("Production papers", x.papers.missing.length, `${x.papers.missing.length} of ${x.papers.expected} expected papers of ${day} not recorded: ${list(x.papers.missing.map((m) => `${m.dept} ${m.shift}`))}`, `/records?day=${x.day}`,
    { title: `${some(x.papers.missing.length, "paper")} of ${x.papers.expected} missing`, detail: list(x.papers.missing.map((m) => `${m.dept} ${m.shift}`)), go: "See them" });
  const quiet = x.machines ?? [], quietWords = list(quiet.map((m) => `${m.machine} ${m.shift}`));
  warn("Production papers", quiet.length, `Machines that usually work and wrote nothing on ${day}: ${quietWords}`, machinesHref(x.day),
    { title: `${some(quiet.length, "machine")} with no paper`, detail: `They work this shift most days: ${quietWords}`, go: "Answer on Today" });
  warn("Attendance", x.noAttendance.length, `Production with no attendance paper (counts 0 man-hours): ${list(x.noAttendance.map((a) => `${a.dept} ${a.shift}`))}`, shifts,
    { title: `${some(x.noAttendance.length, "shift")} with no attendance`, detail: `Counts 0 man-hours: ${list(x.noAttendance.map((a) => `${a.dept} ${a.shift}`))}`, go: "Type it" });
  const q = x.quality;
  if (q) {
    const ofDay = q.issues.filter((i) => i.day === x.day);
    const kind = (prefix: string) => ofDay.filter((i) => i.id.startsWith(prefix));
    warn("Production papers", kind("row-not-counted:").length, `Rows of ${day} the engine could not count`, logOfDay,
      { title: `${some(kind("row-not-counted:").length, "row")} of ${day} not counted`, detail: "The figures leave them out until they are fixed", go: "Check the rows" });
    const flags = kind("paper-flag:");
    warn("Production papers", flags.length, `Rows of ${day} that look copied or carry a wrong Parts #: ${list([...new Set(flags.map((f) => f.what.split(":")[0]))])}`, logOfDay,
      { title: `${some(flags.length, "row")} of ${day} to look at`, detail: "They look copied, or carry a wrong Parts #", go: "Check the rows" });
    const loose = kind("unallocated:");
    warn("Allocation", loose.length, `Rows of ${day} placed on no order (pieces only): ${list(loose.map((i) => `${i.line} ${i.qty ?? 0} pcs`))}`, logOfDay,
      { title: "Pieces sit on no order", detail: `${list([...new Set(loose.map((i) => i.line))].map((l) => `${l} ${formatQty(loose.reduce((n, i) => n + (i.line === l ? i.qty ?? 0 : 0), 0))}`))}, of ${day}`, go: "Give them an MO" });
    const maps = q.sources.find((s) => s.source === "Parts maps");
    if (maps) warn("Parts maps", maps.issues, `${maps.issues} parts-map finding${maps.issues === 1 ? "" : "s"} on the active BoMs: a part without a map is not judged complete`, maps.href ?? null,
      { title: `${some(maps.issues, "gap")} in the parts maps`, detail: "A part with no map is not judged complete", go: "Open the maps" });
    const mtr = q.sources.find((s) => s.source === "MTR");
    const mtrRows = q.issues.filter((i) => i.source === "MTR");
    if (mtr && ["Stale", "Critical", "Missing"].includes(mtr.health)) warn("MTR", 1, `MTR ${mtr.health.toLowerCase()}: ${mtr.note}${mtr.lastUpdate ? ` (last read ${factoryDayISO(new Date(mtr.lastUpdate))} ${factoryClockHHMM(new Date(mtr.lastUpdate))})` : ""}`, handoverHref("mtr"),
      { title: mtr.health === "Critical" ? "The MTR sync failed" : "The MTR sync has not run", detail: "Deliveries stop at the last sync", go: "See the sync" });
    warn("MTR", mtrRows.filter((i) => i.severity !== "critical").length, `MTR rows to correct: ${list(mtrRows.filter((i) => i.severity !== "critical").map((i) => i.what))}`, handoverHref("mtr"),
      { title: "MTR rows to correct", detail: list(mtrRows.filter((i) => i.severity !== "critical").map((i) => i.what)), go: "See the rows" });
  }
  const delayed = x.rows.filter((r) => r.status === "Delayed");
  warn("Delay notes", delayed.filter((r) => reasonOf(r) === NO_REASON).length, `Delayed MOs with no delay reason`, delays,
    { title: `${some(delayed.filter((r) => reasonOf(r) === NO_REASON).length, "late order")} with no reason`, detail: "Nobody wrote why", go: "Write them" });
  warn("Delay notes", delayed.filter((r) => reasonOf(r) !== NO_REASON && !r.action.trim()).length, `Delayed MOs with a reason and no recovery plan`, delays,
    { title: `${some(delayed.filter((r) => reasonOf(r) !== NO_REASON && !r.action.trim()).length, "late order")} with no recovery plan`, detail: "The reason is there, what is done about it is not", go: "Write them" });
  warn("Targets", x.noTarget.length, `No daily target for ${list([...x.noTarget])}: its orders' target and at-risk figures are not judged`, "/admin/library?table=targets",
    { title: "Lines with no daily target", detail: list([...x.noTarget]), go: "Set the target" });
  return readinessOf(items);
}
