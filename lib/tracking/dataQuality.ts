// Data Quality (brief phase 4, part 12): each source's health, the issues to correct with where to correct them, and the
// engine's own reconciliation checks. Read off what the app already judges (the engine's paper gaps, its check of every
// Log row and its consistency checks; the missing papers of the last working day; the MTR sync's runs and stored rows;
// the parts-map check of the active BoMs, counted: its findings are listed on the Gaps tab, #714; the orders' own checks
// and the papers that look copied or carry an unreadable Parts #, which the Plan Tracker's review held until #716), sorted by their effect on committed production. No rule of its own. Pure.
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import type { ConsistencyCheck, LogCheck, PaperGaps } from "./engine";
import type { PapersOfDay } from "./papersNudge";
import { isCriticalPartsIssue, type PartsIssue } from "./bomPartsCheck";
import { gapsHref } from "@/lib/domain/gaps";
import { trackerFindHref } from "@/lib/domain/links";
import type { PaperFlag } from "./recordingLog";
import type { MtrEntry } from "./mtrView";

export type Health = "Healthy" | "Requires review" | "Critical" | "Stale" | "Missing" | "Not applicable" | "Unable to evaluate";
export type Severity = "critical" | "review" | "info";

/** One source of records, as the Overview shows it. */
export interface SourceHealth {
  source: string;
  health: Health;
  /** When it last changed (ISO moment) and the business day it covers (ISO day). */
  lastUpdate: string | null;
  effectiveDay: string | null;
  /** Records judged, and how many of them need a correction (null when it does not apply). */
  total: number | null;
  issues: number;
  note: string;
  /** Where its issues are listed when it is not this page's Issues view (the parts maps: the Gaps tab, #714). */
  href?: string;
}

/** One thing to correct: stable id (the same finding keeps it from run to run), where it is and how to correct it. */
export interface DqIssue {
  id: string;
  severity: Severity;
  source: string;
  line: string;
  mo: string;
  model: string;
  stage: string;
  qty: number | null;
  unit: string;
  day: string | null;
  what: string;
  fix: string;
  href: string;
}

export interface DataQuality {
  asOf: string;
  sources: SourceHealth[];
  issues: DqIssue[];
  reconciliation: ConsistencyCheck[];
}

/** A Log row as the check reads it: its day (ISO), quantity, MO and stage, and why it is off its part's route (#762,
 *  lib/tracking/routingCheck.ts); null for a blank (voided) row. */
export interface DqLogRow { day: string; qty: number; mo: string; stage: string; part: string; offRoute?: string | null }

/** The MTR's state: its last sync run and what its counted rows hold that a person must look at. */
export interface DqMtr {
  lastRun: { at: string; result: string; message: string | null } | null;
  readAt: string | null;
  /** The newest MTR day counted (ISO). */
  lastDay: string | null;
  rows: number;
  textQty: number;
  noMtrNo: number;
  textDate: number;
  /** Groups of rows identical cell for cell (a copy, or two genuine transfers: to be looked at, never dropped). */
  identicalGroups: number;
}

/** An order with the checks its figures fail (`kitOrders` in ./readiness: Closed below plan, Above plan, No stage detail). */
export interface DqOrder { line: ProductLine; mo: string; bom: string; open: boolean; qty: number; complete: number; due: string | null; issues: readonly string[] }

export interface DqInputs {
  /** The factory moment and day now (ISO). */
  now: string;
  today: string;
  /** The newest recorded paper day (ISO), the day the engine's paper gaps judge. */
  paperDay: string | null;
  lastWorkingDay: string | null;
  /** The last working day's expected papers, received and missing. */
  papers: PapersOfDay | null;
  gaps: PaperGaps;
  logChecks: readonly LogCheck[];
  log: readonly (DqLogRow | null)[];
  checks: readonly ConsistencyCheck[];
  mtr: DqMtr;
  parts: Partial<Record<ProductLine, { boms: number; issues: PartsIssue[] } | null>>;
  orders: readonly DqOrder[];
  paperFlags: readonly PaperFlag[];
}

/** The MTR sync is stale past this many hours without a run taken (it runs every hour). */
export const MTR_STALE_HOURS = 3;
const SEVERITY_RANK: Record<Severity, number> = { critical: 0, review: 1, info: 2 };
const valid = (c: LogCheck | undefined) => !c || c.check.startsWith("✓");
const logHref = (day: string | null) => (day ? `/log?day=${day}` : "/log");
const health = (n: { critical: number; review: number }): Health => (n.critical ? "Critical" : n.review ? "Requires review" : "Healthy");
const count = (issues: readonly DqIssue[], source: string) => ({
  critical: issues.filter((i) => i.source === source && i.severity === "critical").length,
  review: issues.filter((i) => i.source === source && i.severity === "review").length,
  all: issues.filter((i) => i.source === source).length,
});
/** The line in the screens' word (TR, LV, MB), whether given so or as the engine's (TX, LV, MB; USS / PSS are LV). */
const lineWord = (l: string | undefined): string => (l === "TR" ? l : screenLineOf(l) ?? "");
const hoursBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 3_600_000;


export function dataQualityOf(x: DqInputs): DataQuality {
  const issues: DqIssue[] = [];
  const add = (i: Omit<DqIssue, "line" | "mo" | "model" | "stage" | "qty" | "unit" | "day"> & Partial<DqIssue>) =>
    issues.push({ mo: "", model: "", stage: "", qty: null, unit: "", day: null, ...i, line: lineWord(i.line) }); // one word per line: TR, LV, MB

  // production papers: the papers the last working day expected and did not get; rows the engine could not count
  for (const m of x.papers?.missing ?? []) {
    add({ id: `paper-missing:${x.papers!.day}:${m.dept}:${m.shift}`, severity: "review", source: "Production papers", line: m.line, day: x.papers!.day, stage: m.dept,
      what: `${m.dept} ${m.shift} shift: expected paper not recorded`, fix: "Get the paper from the supervisor, or tick No production on Shifts", href: `/shifts?day=${x.papers!.day}` });
  }
  x.log.forEach((r, i) => {
    const c = x.logChecks[i];
    if (!r || valid(c)) return;
    add({ id: `row-not-counted:${i}`, severity: "critical", source: "Production papers", line: c?.line ?? "", mo: r.mo, stage: r.stage, qty: r.qty, unit: "pcs", day: r.day,
      what: `${r.qty} × ${r.part || "pieces"} at ${r.stage || "?"} not counted: ${c!.check}`, fix: "Fix or void the row on the Log", href: logHref(r.day) });
  });
  // a row on a stage or machine off its part's route (Routing, #762): recorded and counted as it is
  x.log.forEach((r, i) => {
    if (!r?.offRoute) return;
    add({ id: `off-route:${i}`, severity: "review", source: "Off route", line: x.logChecks[i]?.line ?? "", mo: r.mo, stage: r.stage, qty: r.qty, unit: "pcs", day: r.day,
      what: `${r.qty} × ${r.part} at ${r.stage}: ${r.offRoute}`, fix: "Correct the machine or stage on the Log, or add it to the part's route (Planning library › Routing)", href: logHref(r.day) });
  });
  for (const f of x.paperFlags) {
    add({ id: `paper-flag:${f.reason}:${f.row}`, severity: "review", source: "Production papers", line: f.line, mo: f.mo, model: f.bom, qty: f.pieces, unit: "pcs", day: f.day || null,
      what: `${f.reason}: ${f.detail}`, fix: f.reason === "Possible duplicate" ? "Void the copy on the Log" : "Correct the Parts # on the Log", href: logHref(f.day || null) });
  }
  // a valid row placed on no order: pieces only, credited to nothing
  const loose = new Map<string, { qty: number; rows: number; day: string }>();
  x.log.forEach((r, i) => {
    const c = x.logChecks[i];
    if (!r || !c || !valid(c) || c.placements.length || r.mo) return;
    const k = c.line || "?", was = loose.get(k) ?? { qty: 0, rows: 0, day: r.day };
    loose.set(k, { qty: was.qty + r.qty, rows: was.rows + 1, day: r.day > was.day ? r.day : was.day });
  });
  for (const [line, l] of loose) {
    add({ id: `unallocated:${line}`, severity: "info", source: "Allocation", line, qty: l.qty, unit: "pcs", day: l.day,
      what: `${l.rows} recorded rows with no MO, FG or BoM placed on no order (pieces only)`, fix: "Give the rows their MO on the Log where the paper names one", href: "/log" });
  }

  // the orders whose figures fail a check: closed below their plan, more than their plan, no stage detail to track
  for (const o of x.orders) {
    for (const k of o.issues) {
      const what = k === "Closed below plan" ? `Closed with ${o.complete} of ${o.qty} made` : k === "Above plan" ? `More recorded than the plan asks (${o.complete} of ${o.qty} complete)` : "Open order with no stage detail (no BoM components to track)";
      add({ id: `order:${k}:${o.line}:${o.mo}:${o.bom}`, severity: k === "No stage detail" ? "info" : "review", source: "Orders", line: o.line, mo: o.mo, model: o.bom, qty: o.qty, unit: "units", day: o.due,
        what: `${k}: ${what}`, fix: "Check the order on the Plan Tracker", href: trackerFindHref(o.line, o.mo || o.bom, !o.open) });
    }
  }

  // attendance and stage order on the newest paper day (the engine's paper gaps)
  for (const a of x.gaps.noAttendance) {
    add({ id: `no-attendance:${x.paperDay}:${a.dept}:${a.shift}`, severity: "review", source: "Attendance", stage: a.dept, day: x.paperDay,
      what: `${a.dept} ${a.shift}: production recorded, no attendance paper (counts 0 man-hours)`, fix: "Record the attendance paper, or type it on Shifts", href: `/shifts?day=${x.paperDay ?? ""}` });
  }
  for (const b of x.gaps.below) {
    add({ id: `stage-below:${b.mo}:${b.part}:${b.stage}`, severity: "review", source: "Stage order", line: String(b.line ?? ""), mo: b.mo, model: b.fgBom, stage: b.stage,
      qty: typeof b.laterRecorded === "number" ? b.laterRecorded - b.recorded : null, unit: "units", day: x.paperDay,
      what: `${b.part}: ${b.stage} ${b.recorded} recorded below ${b.laterStage} ${b.laterRecorded}`, fix: `Find the ${b.stage} paper of ${b.part}`, href: `/tracker/find?mo=${encodeURIComponent(b.mo)}` });
  }

  // MTR: the sync's freshness and the rows a person must read
  const m = x.mtr;
  if (m.lastRun && !["ok", "unchanged"].includes(m.lastRun.result)) {
    add({ id: "mtr-run-failed", severity: "critical", source: "MTR", day: m.lastRun.at.slice(0, 10), what: `Last MTR sync ${m.lastRun.result}${m.lastRun.message ? `: ${m.lastRun.message}` : ""}`, fix: "Check the MTR sheet's sharing and n8n / Hermes", href: "/log/mtr" });
  }
  for (const [k, n, what] of [["text-qty", m.textQty, "quantity that is not a number (held, not counted)"], ["no-mtr-no", m.noMtrNo, "no MTR number"], ["text-date", m.textDate, "date that is not a day (left out)"], ["identical", m.identicalGroups, "groups of identical rows (a copy or two real transfers: check the MTR documents)"]] as const) {
    if (n) add({ id: `mtr-${k}`, severity: "review", source: "MTR", qty: n, unit: k === "identical" ? "groups" : "rows", what: `${n} MTR row${n === 1 ? "" : "s"} with ${what}`, fix: "Correct the row on the MTR sheet: the next sync takes it", href: "/log/mtr" });
  }

  // the engine's own reconciliation: a failed check is a figure that differs from itself somewhere
  for (const c of x.checks.filter((c) => !c.ok)) {
    add({ id: `check:${c.name}`, severity: "critical", source: "Reconciliation", what: `${c.name}: ${c.what}`, fix: "Report it: two screens show different figures for the same thing", href: "/log/quality?view=reconcile" });
  }

  issues.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.source.localeCompare(b.source) || (b.day ?? "").localeCompare(a.day ?? "") || a.id.localeCompare(b.id));

  // the overview: one row per source
  const sources: SourceHealth[] = [];
  const src = (source: string, s: Omit<SourceHealth, "source" | "issues" | "health"> & { health?: Health }) => {
    const n = count(issues, source);
    sources.push({ ...s, source, issues: n.all, health: s.health ?? health(n) });
  };
  const papersStale = x.paperDay !== null && x.lastWorkingDay !== null && x.paperDay < x.lastWorkingDay;
  src("Production papers", {
    health: x.paperDay === null ? "Missing" : count(issues, "Production papers").critical ? "Critical" : papersStale ? "Stale" : undefined,
    lastUpdate: null, effectiveDay: x.paperDay, total: x.log.filter(Boolean).length,
    note: x.papers ? `${x.papers.received} of ${x.papers.expected} expected papers of ${x.papers.day} recorded` : "No working day judged yet",
  });
  src("Attendance", { lastUpdate: null, effectiveDay: x.paperDay, total: null, note: "Department shifts with production and no attendance paper, newest paper day" });
  src("Off route", { lastUpdate: null, effectiveDay: x.paperDay, total: x.log.filter(Boolean).length, note: "Rows on a stage or machine their part's route (Planning library › Routing) does not have" });
  src("Stage order", { lastUpdate: null, effectiveDay: x.paperDay, total: null, note: "An earlier stage recorded below a later one (a missing paper)" });
  src("Orders", { lastUpdate: null, effectiveDay: x.paperDay, total: x.orders.length, note: "Orders closed below their plan, above their plan, or with no stage detail" });
  src("Allocation", { lastUpdate: null, effectiveDay: x.paperDay, total: x.log.filter(Boolean).length, note: "Rows counted on no order (pieces only)" });
  const mtrAge = m.lastRun ? hoursBetween(m.lastRun.at, x.now) : null;
  src("MTR", {
    health: !m.lastRun ? "Missing" : count(issues, "MTR").critical ? "Critical" : mtrAge! > MTR_STALE_HOURS ? "Stale" : undefined,
    lastUpdate: m.readAt ?? m.lastRun?.at ?? null, effectiveDay: m.lastDay, total: m.rows,
    note: m.lastRun ? `Last sync ${m.lastRun.result}; stale after ${MTR_STALE_HOURS} h without a run` : "The sync has not run",
  });
  // the parts maps of the active BoMs: their findings are listed on the one Gaps tab (#714), counted here
  const mapped = Object.entries(x.parts).filter((e): e is [string, { boms: number; issues: PartsIssue[] }] => !!e[1]);
  const mapIssues = mapped.flatMap(([, r]) => r.issues), mapCritical = mapIssues.filter(isCriticalPartsIssue).length;
  sources.push({
    source: "Parts maps", issues: mapIssues.length, href: gapsHref("maps", mapped.find(([, r]) => r.issues.length)?.[0] as ProductLine | undefined),
    health: !mapped.length ? "Unable to evaluate" : health({ critical: mapCritical, review: mapIssues.length - mapCritical }),
    lastUpdate: null, effectiveDay: x.today, total: mapped.reduce((t, [, r]) => t + r.boms, 0),
    note: "Active BoMs checked (an open MO on the plans or the weekly sheet in force); the findings are on Planning library › Gaps",
  });
  src("Reconciliation", { lastUpdate: null, effectiveDay: x.paperDay, total: x.checks.length, note: "The engine's consistency checks and each line's Plan Tracker, Dashboard and Trace totals: the same figure wherever it shows" });
  for (const s of ["Material cost", "Scrap", "Machine receipt of plans", "ERP closing dates"]) {
    sources.push({ source: s, health: "Not applicable", lastUpdate: null, effectiveDay: null, total: null, issues: 0, note: "Not recorded in the factory: not available" });
  }

  return { asOf: x.now, sources, issues, reconciliation: [...x.checks] };
}

/** What the counted MTR rows hold that a person must read (the gone rows are counted nowhere and left out). */
export function mtrRowQuality(entries: readonly MtrEntry[]): Pick<DqMtr, "rows" | "textQty" | "noMtrNo" | "textDate" | "identicalGroups" | "lastDay"> {
  const live = entries.filter((e) => !e.gone);
  const same = new Map<string, number>();
  for (const e of live) { const k = JSON.stringify([e.day, e.dateText, e.soi, e.msn, e.product, e.code, e.mtrNo, e.qty, e.status, e.mo]); same.set(k, (same.get(k) ?? 0) + 1); }
  const days = live.map((e) => e.day).filter(Boolean).sort();
  return {
    rows: live.length, textQty: live.filter((e) => e.qty === null).length, noMtrNo: live.filter((e) => !e.mtrNo).length,
    textDate: live.filter((e) => !e.day).length, identicalGroups: [...same.values()].filter((n) => n > 1).length, lastDay: days.at(-1) ?? null,
  };
}

/** A Log grid row as the check reads it (null for a blank, voided row). */
export function dqLogRow(c: readonly unknown[], cols: { date: number; qty: number; mo: number; stage: number; part: number }, isoOfSerial: (n: number) => string): DqLogRow | null {
  const d = c[cols.date], q = c[cols.qty];
  if (typeof d !== "number" || typeof q !== "number") return null;
  return { day: isoOfSerial(Math.floor(d)), qty: q, mo: String(c[cols.mo] ?? "").trim(), stage: String(c[cols.stage] ?? "").trim(), part: String(c[cols.part] ?? "").trim() };
}
