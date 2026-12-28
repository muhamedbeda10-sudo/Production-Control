// Data Quality (brief phase 4, part 12): each source's health, the issues to correct with where to correct them, and the
// engine's own reconciliation checks. Read off what the app already judges (the engine's paper gaps, its check of every
// Log row and its consistency checks; the missing papers of the last working day; the MTR sync's runs and stored rows;
// the parts-map check of the active BoMs, counted: its findings are listed on the Gaps tab, #714; the orders' own checks
// and the papers that look copied or carry an unreadable Parts #, which the Plan Tracker's review held until #716), sorted by their effect on committed production. No rule of its own. Pure.
import { componentName, componentWords } from "@/lib/domain/componentName";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { COMPARED } from "@/lib/domain/rules/cuttingPrograms";
import { programsDiffer, type CutProject } from "./cutPrograms";
import type { ConsistencyCheck, LogCheck, PaperGaps } from "./engine";
import type { PapersOfDay } from "./papersNudge";
import { isCriticalPartsIssue, type PartsIssue } from "./bomPartsCheck";
import { gapsHref } from "@/lib/domain/gaps";
import { handoverHref, trackerFindHref } from "@/lib/domain/links";
import type { PaperFlag } from "./recordingLog";
import { noOrderModelOf } from "./logReview";
import { mtrLive, type MtrEntry } from "./mtrView";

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
  /** What it says whatever its row's place in the Log: an accepted finding (#1254) is found again by it. */
  mark: string;
  /** How many records it stands for (81 MTR rows with no number); most stand for one. */
  rows: number;
  /** Findings alike share it, one row on the screen; `alike` = what they have in common. */
  group: string;
  alike: string;
}

/** A finding accepted as it is (#1254): how many of its mark were accepted, why and by whom. */
export interface Accepted { mark: string; count: number; reason: string; acceptedBy: string | null }
export type AcceptedIssue = DqIssue & { reason: string; acceptedBy: string | null };

/** How many records each mark has now: what an acceptance keeps, and is checked against. */
export function markCounts(issues: readonly DqIssue[]): Map<string, number> {
  const n = new Map<string, number>();
  for (const i of issues) n.set(i.mark, (n.get(i.mark) ?? 0) + i.rows);
  return n;
}

/** The findings still to correct, and those accepted as they are. A mark with more findings than were accepted is back
 *  on the list whole; a critical one is never accepted. */
export function splitAccepted(issues: readonly DqIssue[], accepted: readonly Accepted[]): { open: DqIssue[]; accepted: AcceptedIssue[] } {
  const by = new Map(accepted.map((a) => [a.mark, a])), now = markCounts(issues);
  const open: DqIssue[] = [], kept: AcceptedIssue[] = [];
  for (const i of issues) {
    const a = i.severity === "critical" ? undefined : by.get(i.mark);
    if (a && now.get(i.mark)! <= a.count) kept.push({ ...i, reason: a.reason, acceptedBy: a.acceptedBy }); else open.push(i);
  }
  return { open, accepted: kept };
}

/** The findings alike together, in the order given (#1254): one row on the screen each, its findings under it. */
export function alikeGroups<T extends DqIssue>(issues: readonly T[]): { key: string; issues: T[] }[] {
  const by = new Map<string, T[]>();
  for (const i of issues) { const g = by.get(i.group); if (g) g.push(i); else by.set(i.group, [i]); }
  return [...by].map(([key, list]) => ({ key, issues: list }));
}

export interface DataQuality {
  asOf: string;
  sources: SourceHealth[];
  issues: DqIssue[];
  /** Accepted as they are (#1254): off the list and the sources' counts. */
  accepted: AcceptedIssue[];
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
  accepted?: readonly Accepted[];
  /** The panel projects counted by their cutting programs (ADR 0150). */
  programs?: readonly CutProject[];
}

/** The MTR sync is stale past this many hours without a run taken (it runs every hour). */
export const MTR_STALE_HOURS = 3;
const SEVERITY_RANK: Record<Severity, number> = { critical: 0, review: 1, info: 2 };
/** Counted, or kept only to be compared (whole units of a project that counts by its cutting programs, ADR 0150). */
const valid = (c: LogCheck | undefined) => !c || c.check === COMPARED || c.check.startsWith("✓");
const logHref = (day: string | null) => (day ? `/records?day=${day}` : "/records");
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
  const found: DqIssue[] = [];
  const add = (i: Omit<DqIssue, "line" | "mo" | "model" | "stage" | "qty" | "unit" | "day" | "mark" | "rows" | "group" | "alike"> & Partial<DqIssue>) =>
    found.push({ mo: "", model: "", stage: "", qty: null, unit: "", day: null, mark: i.id, rows: 1, group: i.id, alike: i.what, ...i, line: lineWord(i.line) }); // one word per line: TR, LV, MB

  // production papers: the papers the last working day expected and did not get; rows the engine could not count
  for (const m of x.papers?.missing ?? []) {
    add({ id: `paper-missing:${x.papers!.day}:${m.dept}:${m.shift}`, group: `paper-missing:${x.papers!.day}`, alike: "Expected papers not recorded", severity: "review", source: "Production papers", line: m.line, day: x.papers!.day, stage: m.dept,
      what: `${m.dept} ${m.shift} shift: expected paper not recorded`, fix: "Get the paper from the supervisor, or tick No production in Records", href: `/records?view=attendance&day=${x.papers!.day}` });
  }
  x.log.forEach((r, i) => {
    const c = x.logChecks[i];
    if (!r || valid(c)) return;
    add({ id: `row-not-counted:${i}`, group: `row-not-counted:${c?.line ?? ""}:${c!.check}`, alike: `Rows not counted: ${c!.check}`, severity: "critical", source: "Production papers", line: c?.line ?? "", mo: r.mo, stage: r.stage, qty: r.qty, unit: "pcs", day: r.day,
      what: `${r.qty} × ${componentName(r.part) || "pieces"} at ${r.stage || "?"} not counted: ${c!.check}`, fix: "Fix or void the row in Records", href: logHref(r.day) });
  });
  // a row on a stage or machine off its part's route (Routing, #762): recorded and counted as it is
  x.log.forEach((r, i) => {
    if (!r?.offRoute) return;
    add({ id: `off-route:${i}`, mark: ["off-route", r.day, r.mo, r.stage, r.part, r.qty, r.offRoute].join("|"), group: ["off-route", x.logChecks[i]?.line ?? "", r.part, r.stage, r.offRoute].join("|"), alike: `${componentName(r.part)} at ${r.stage}: ${componentWords(r.offRoute)}`, severity: "review", source: "Off route", line: x.logChecks[i]?.line ?? "", mo: r.mo, stage: r.stage, qty: r.qty, unit: "pcs", day: r.day,
      what: `${r.qty} × ${componentName(r.part)} at ${r.stage}: ${componentWords(r.offRoute)}`, fix: "Correct the machine or stage in Records, or add it to the part's route (Setup › Factory settings › Routing)", href: logHref(r.day) });
  });
  for (const f of x.paperFlags) {
    add({ id: `paper-flag:${f.reason}:${f.row}`, mark: ["paper-flag", f.reason, f.day, f.mo, f.bom, f.pieces, f.detail].join("|"), group: `paper-flag:${f.reason}:${f.line}`, alike: f.reason, severity: "review", source: "Production papers", line: f.line, mo: f.mo, model: f.bom, qty: f.pieces, unit: "pcs", day: f.day || null,
      what: `${f.reason}: ${f.detail}`, fix: f.reason === "Possible duplicate" ? "Void the copy in Records" : "Correct the Parts # in Records", href: logHref(f.day || null) });
  }
  // a valid row placed on no order: pieces only, credited to nothing; a finding a line and day, so a report warns of its own day alone (R013)
  const loose = new Map<string, { line: string; qty: number; rows: number; day: string }>();
  // the models made before their order is on the plan (ADR 0139): counted in the day's production, on no order
  const noOrder = new Map<string, { rows: number; day: string; line: string }>();
  x.log.forEach((r, i) => {
    const c = x.logChecks[i];
    if (!r || !c || !valid(c) || c.check === COMPARED || c.placements.length || r.mo) return;
    const model = noOrderModelOf(c.check);
    if (model) {
      const was = noOrder.get(model) ?? { rows: 0, day: r.day, line: c.line };
      noOrder.set(model, { ...was, rows: was.rows + 1, day: r.day > was.day ? r.day : was.day });
      return;
    }
    const line = c.line || "?", k = `${line}|${r.day}`, was = loose.get(k) ?? { line, qty: 0, rows: 0, day: r.day };
    loose.set(k, { ...was, qty: was.qty + r.qty, rows: was.rows + 1 });
  });
  for (const { line, ...l } of [...loose.values()].sort((a, b) => a.line.localeCompare(b.line) || b.day.localeCompare(a.day))) {
    add({ id: `unallocated:${line}:${l.day}`, group: `unallocated:${line}`, alike: "Rows with no MO, FG or BoM placed on no order (pieces only)", rows: l.rows, severity: "info", source: "Allocation", line, qty: l.qty, unit: "pcs", day: l.day,
      what: `${l.rows} recorded rows with no MO, FG or BoM placed on no order (pieces only)`, fix: "Give the rows their MO in Records where the paper names one", href: logHref(l.day) });
  }

  for (const [model, m] of noOrder) {
    add({ id: `no-order:${model}`, rows: m.rows, severity: "review", source: "Production papers", line: m.line, model, day: m.day,
      what: `${m.rows} recorded rows of ${model}, a model no order on the plans asks for yet: they are on no order`, fix: "Add its order to the plan; the same rows then count on it", href: logHref(m.day) });
  }

  // the whole units a cutting paper wrote beside those the project's programs make (ADR 0150): the programs count
  for (const p of x.programs ?? []) {
    const differ = programsDiffer(p), last = p.days.at(-1);
    if (differ) add({ id: `cut-programs:${p.fg}`, mark: ["cut-programs", p.fg, p.said, p.units].join("|"), alike: "Cutting messages and programs differ", severity: "review", source: "Production papers", line: p.line, model: p.fg, stage: "Cutting", qty: p.said, unit: "units", day: last?.day ?? null,
      what: `${p.fg}: ${differ}`, fix: "Check the runs written on the cutting papers, then the message", href: logHref(last?.day ?? null) });
  }

  // the orders whose figures fail a check: closed below their plan, more than their plan, no stage detail to track
  for (const o of x.orders) {
    for (const k of o.issues) {
      const what = k === "Closed below plan" ? `Closed with ${o.complete} of ${o.qty} made` : k === "Above plan" ? `More recorded than the plan asks (${o.complete} of ${o.qty} complete)` : "Open order with no stage detail (no BoM components to track)";
      add({ id: `order:${k}:${o.line}:${o.mo}:${o.bom}`, mark: ["order", k, o.line, o.mo, o.bom, o.complete, o.qty].join("|"), group: `order:${k}:${o.line}`, alike: k, severity: k === "No stage detail" ? "info" : "review", source: "Orders", line: o.line, mo: o.mo, model: o.bom, qty: o.qty, unit: "units", day: o.due,
        what: `${k}: ${what}`, fix: "Check the order in Orders", href: trackerFindHref(o.line, o.mo || o.bom, !o.open) });
    }
  }

  // attendance on the newest paper day (the engine's paper gaps); an earlier stage recorded below a later one is no issue:
  // the later stage closes it (ADR 0025, #797)
  for (const a of x.gaps.noAttendance) {
    add({ id: `no-attendance:${x.paperDay}:${a.dept}:${a.shift}`, group: `no-attendance:${x.paperDay}`, alike: "Production recorded, no attendance paper (counts 0 man-hours)", severity: "review", source: "Attendance", stage: a.dept, day: x.paperDay,
      what: `${a.dept} ${a.shift}: production recorded, no attendance paper (counts 0 man-hours)`, fix: "Record the attendance paper, or type it in Records", href: `/records?view=attendance&day=${x.paperDay ?? ""}` });
  }

  // MTR: the sync's freshness and the rows a person must read
  const m = x.mtr;
  if (m.lastRun && !["ok", "unchanged"].includes(m.lastRun.result)) {
    add({ id: "mtr-run-failed", severity: "critical", source: "MTR", day: m.lastRun.at.slice(0, 10), what: `Last MTR sync ${m.lastRun.result}${m.lastRun.message ? `: ${m.lastRun.message}` : ""}`, fix: "Check the MTR sheet's sharing and n8n / Hermes", href: handoverHref("mtr") });
  }
  for (const [k, n, what] of [["text-qty", m.textQty, "quantity that is not a number (held, not counted)"], ["no-mtr-no", m.noMtrNo, "no MTR number"], ["text-date", m.textDate, "date that is not a day (left out)"], ["identical", m.identicalGroups, "groups of identical rows (a copy or two real transfers: check the MTR documents)"]] as const) {
    if (n) add({ id: `mtr-${k}`, rows: n, severity: "review", source: "MTR", qty: n, unit: k === "identical" ? "groups" : "rows", what: `${n} MTR row${n === 1 ? "" : "s"} with ${what}`, fix: "Correct the row on the MTR sheet: the next sync takes it", href: handoverHref("mtr") });
  }

  // the engine's own reconciliation: a failed check is a figure that differs from itself somewhere
  for (const c of x.checks.filter((c) => !c.ok)) {
    add({ id: `check:${c.name}`, severity: "critical", source: "Reconciliation", what: `${c.name}: ${c.what}`, fix: "Report it: two screens show different figures for the same thing", href: "/reports/checks?view=reconcile" });
  }

  found.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.source.localeCompare(b.source) || (b.day ?? "").localeCompare(a.day ?? "") || a.id.localeCompare(b.id));

  const { open: issues, accepted } = splitAccepted(found, x.accepted ?? []);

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
  src("Off route", { lastUpdate: null, effectiveDay: x.paperDay, total: x.log.filter(Boolean).length, note: "Rows on a stage or machine their part's route (Setup › Factory settings › Routing) does not have" });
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
    note: "Active BoMs checked (an open MO on the plans or the weekly sheet in force); the findings are on Setup › Parts maps, Gaps",
  });
  src("Reconciliation", { lastUpdate: null, effectiveDay: x.paperDay, total: x.checks.length, note: "The engine's consistency checks and each line's Orders, Today and order-page totals: the same figure wherever it shows" });
  for (const s of ["Material cost", "Machine receipt of plans", "ERP closing dates"]) {
    sources.push({ source: s, health: "Not applicable", lastUpdate: null, effectiveDay: null, total: null, issues: 0, note: "Not recorded in the factory: not available" });
  }

  return { asOf: x.now, sources, issues, accepted, reconciliation: [...x.checks] };
}

/** What the counted MTR rows hold that a person must read (the gone rows are counted nowhere and left out). */
export function mtrRowQuality(entries: readonly MtrEntry[]): Pick<DqMtr, "rows" | "textQty" | "noMtrNo" | "textDate" | "identicalGroups" | "lastDay"> {
  const live = entries.filter(mtrLive);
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
