import "server-only";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { serialOf } from "@/lib/domain/dates";
import { downtimeLabel } from "@/lib/domain/downtime";
import { componentName } from "@/lib/domain/componentName";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import type { MarkLine } from "@/lib/domain/paperCells";
import { machineWorkCentre, WORK_CENTRE_LABEL } from "@/lib/domain/shifts";
import { rowsOfLine } from "@/lib/domain/lv";
import { norm } from "@/lib/tracking/partsMap";
import { prisma } from "@/lib/db";
import type { DeptMade } from "@/lib/domain/assistant/answer";
import { dayDepts, type DeptDayRow } from "@/lib/tracking/dayDepts";
import { dayMachines, type DayMachine } from "@/lib/tracking/dayMachines";
import { isOff } from "@/lib/tracking/engine";
import { looseOf, type DecideWait } from "@/lib/tracking/workRules";
import type { Quiet } from "@/lib/tracking/machinePapers";
import { inSheets, machineName } from "@/lib/tracking/machineDays";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { outsideOf } from "@/lib/tracking/rowPlaces";
import { looseFits } from "./looseFits";
import { bomsOnPlan, planBomOf, type BomOf } from "./planBoms";
import { partNos } from "@/lib/domain/rules/partNumbers";
import { planStageOf } from "@/lib/domain/rules/routing";
import type { OutsideRow } from "@/lib/tracking/outsideGroups";
import { stopHoursByWindow } from "./downtime";
import { logError } from "./errorLog";
import { shiftFacts } from "./facts";
import { owedPapers, type OwedPapers } from "./machinePapers";
import { recordsFeed, type RecordsFeed } from "./recordsPage";
import { todayView, type TodayLine, type TodayView } from "./today";
import { engineTracker, logView, noAttendanceOfDay, trackingInputs, type TrackerRun } from "./tracking";

// Today's feed (#1326, ADR 0141): is the day recorded right, and what did each machine make. The papers it still owes
// (R025), its machines against their usual day (R017, R018), what the day added up to by department (R006, R026), and
// what stands outside the orders. Every figure is one another page or the Daily Report shows.

const isExtraRow = (e: Pick<LogEntry, "extra">) => e.extra !== undefined;

/** The days a machine's own panel can look back over. */
export const MACHINE_DAYS = 30;
export interface MachineStop { day: string; machine: string; hours: number; why: string }
export interface TodayPage {
  /** Empty for a person who may not open the records. */ feed: RecordsFeed;
  /** Null = the day's papers could not be read. */ owed: OwedPapers | null; /** The departments ticked "No production". */ quiet: Quiet[];
  noAttendance: { dept: string; shift: string }[];
  machines: DayMachine[]; stops: MachineStop[]; /** The stops could not be read, so no machine that stood is named. */ stopsUnread: boolean;
  depts: DeptDayRow[]; lines: TodayLine[]; shift: TodayView["shift"]; mtrTo: string | null;
  /** The pieces that wait for a missing part, a component of an order a row, the most first. */ waiting: DecideWait[];
}

/** What stands on the orders with no whole unit to show for it, a component a row: the Parts window's own loose pieces. */
function waitingOf(run: TrackerRun): DecideWait[] {
  return run.parts.flatMap((o) => {
    const line = screenLineOf(o.line);
    return !line ? [] : o.components.flatMap((c) => looseOf({ line, mo: o.mo, bom: o.bom || o.fgBom, part: componentName(c.component), stages: c.stages.map((x) => ({ ...x, parts: x.parts.map((p) => ({ key: `${p.no}|${p.name}`, done: p.done, perUnit: p.perUnit })) })) }) ?? []);
  });
}

/** The hours each machine stood on each of some days, off one read. */
async function stopsByDay(days: readonly string[], now: Date): Promise<MachineStop[]> {
  const all = await stopHoursByWindow(days.map((d) => ({ from: d, to: d })), now);
  return days.flatMap((day, i) => all[i].map((s) => ({ day, machine: s.machine, hours: s.hours, why: s.reason?.trim() || downtimeLabel(s.reasonCode, s.reason) })));
}

/** What the person may open: the lines whose orders they see, the records, the floor's stops. */
export interface TodaySees { lines: readonly ProductLine[]; records: boolean; floor: boolean }
/** The day's records with nothing in them: what a person sees who may not open them. */
const blank = (f: RecordsFeed): RecordsFeed => ({ at: f.at, from: f.from, to: f.to, days: f.days, entries: [], att: [], zero: [], extra: [], stops: [], files: {}, texts: {}, reviewed: {}, missing: [], grid: [], tabs: { prod: 0, att: 0, stops: 0, byPaper: {} }, waits: {} });

type Shown = Pick<PageDay, "day" | "shift">;
/** Who was said to have made nothing on the shift shown: a department, or one line of it. */
const marksOf = (d: Shown, feed: RecordsFeed): (Quiet & { line: MarkLine })[] =>
  feed.zero.flatMap((z) => (!z.voided && z.day === d.day && (d.shift === "full" || z.shift.toLowerCase() === d.shift) && (z.shift === "Day" || z.shift === "Night") ? [{ who: z.dept.trim(), shift: z.shift, line: screenLineOf(z.line) ?? "" }] : []));
/** What the day added up to by department, on the shift asked: Today's own rows, and those the card over one of them reads. */
function deptRows(d: Shown, lines: readonly ProductLine[], { run, feed, owed, facts, offDays }: { run: TrackerRun; feed: RecordsFeed; owed: OwedPapers | null; facts: Awaited<ReturnType<typeof shiftFacts>>; offDays: string }): DeptDayRow[] {
  const shown = [...feed.entries, ...feed.extra].filter((e) => !e.voided && (d.shift === "full" || e.shift.toLowerCase() === d.shift));
  // one line of a department made nothing, and owes no paper of the day's other shift
  const none = marksOf(d, feed).filter((q) => !owed?.missing.some((m) => m.dept === q.who && screenLineOf(m.line) === q.line));
  return dayDepts({
    day: d.day,
    facts: facts?.depts ?? [], lines, mtrTo: run.mtrTo, works: !isOff(serialOf(d.day)!, offDays),
    came: { papers: shown.filter((e) => !isExtraRow(e)), missing: owed?.missing.map((m) => m.dept) ?? [], none, mtr: (facts?.summary.mtrLines ?? 0) > 0 },
    waits: shown.flatMap((e) => (e.went?.at === "waiting" && e.placedMo && feed.waits[e.id] ? [{ line: e.line, stage: e.stage, component: e.part, mo: e.placedMo, says: feed.waits[e.id] }] : [])),
  });
}
const factsOf = (d: Shown) => shiftFacts(d.day, d.shift === "full" ? "" : d.shift === "day" ? "Day" : "Night");
const offDaysNow = async () => String((await trackingInputs())?.settings.offDays ?? "");

/** One row of the day's departments on one line, with the Daily Report's cells it is made of (#1355). */
export async function dayDeptOf(d: Shown, line: ProductLine, key: string, now = new Date()) {
  const [run, feed, owed, facts, offDays] = await Promise.all([engineTracker(d.day), recordsFeed(d.day, d.day), owedPapers(d.day, d.shift, now), factsOf(d), offDaysNow()]);
  if (!run || !feed || !facts) return null;
  const row = deptRows(d, [line], { run, feed, owed, facts, offDays }).find((r) => r.key === key);
  return row ? { shares: row.cells[line], cells: facts.depts } : null;
}

/** What each department made on a day, both shifts, by line, and why one shows nothing (#1425): Today's own rows. Delivery
 *  is not made here, so it is left out. */
export async function deptsMade(day: string, lines: readonly ProductLine[], now = new Date()): Promise<Map<ProductLine, DeptMade[]> | null> {
  const d: Shown = { day, shift: "full" };
  const [run, feed, owed, facts, offDays] = await Promise.all([engineTracker(day), recordsFeed(day, day), owedPapers(day, "full", now), factsOf(d), offDaysNow()]);
  if (!run || !feed || !facts) return null;
  const rows = deptRows(d, lines, { run, feed, owed, facts, offDays });
  // the same reading over the rows that were taken off. The engine says no line of them and a box's FG reads as a panel's,
  // so theirs is the line whose plan holds the order or the FG; one that no plan names gives no reason
  const planned = new Map((["LV", "MB"] as const).flatMap((line) => rowsOfLine(run.lv, line).flatMap((r) => [r.fgCode ?? "", r.mo].filter(Boolean).map((k) => [norm(k), line] as const))));
  const gone = feed.entries.flatMap((e) => {
    const line = !e.voided ? null : planned.get(norm(e.mo)) ?? planned.get(norm(e.fg)) ?? (e.line === "TR" && (e.bom || /^(FG-\d|TX-)/i.test(e.fg)) ? e.line : null);
    return line ? [{ ...e, line }] : [];
  });
  const off = dayDepts({ day, facts: facts.depts, lines, mtrTo: null, works: true, waits: [], came: { papers: gone, missing: [], mtr: false } });
  return new Map(lines.map((line) => [line, rows.flatMap((r, i) => (r.key === "deliver" ? [] : r.cells[line].map((c, at): DeptMade => ({
    key: r.key, name: c.word ? STEP_NAME[c.word] ?? r.label : r.label,
    none: c.state === "made" ? null : off[i].cells[line][at].state === "made" ? "off" : c.state === "nopaper" ? "paper" : "work",
    parts: c.parts,
  }))))]));
}
const STEP_NAME: Record<string, string> = { cut: "Cutting", pressed: "Pressing", bent: "Bending" };

/** What the person may not open is not named. Null while nothing is recorded. */
export async function todayPage(d: PageDay, { lines, records, floor }: TodaySees, now = new Date()): Promise<TodayPage | null> {
  const days = Array.from({ length: MACHINE_DAYS }, (_, i) => addDaysISO(d.day, i - MACHINE_DAYS + 1));
  const [run, feed, view, owed, noAttendance, facts, log, machines, stops] = await Promise.all([
    engineTracker(d.day), recordsFeed(d.day, d.day), todayView(d.day, d.shift, now), owedPapers(d.day, d.shift, now),
    !floor ? [] : noAttendanceOfDay(d.day, d.shift === "full" ? undefined : d.shift === "day" ? "Day" : "Night").catch(() => []),
    factsOf(d),
    // every row up to the day, each on the line the engine placed it on
    records ? logView("2000-01-01", d.day) : null,
    prisma.machine.findMany({ select: { name: true, dept: true, center: true } }),
    !floor ? [] : stopsByDay(days, now).catch((e: unknown) => { logError("[today] the stops failed", e); return null; }),
  ]);
  if (!run || !feed || !view) return null;
  const centres = new Map(machines.map((m) => { const c = machineWorkCentre(m.dept, m.center); return [machineName(m.name).toLowerCase(), c ? WORK_CENTRE_LABEL[c] : m.dept]; }));
  const own = [...feed.entries, ...feed.extra];
  return {
    feed: records ? feed : blank(feed), owed: records ? owed : null, noAttendance, quiet: records ? marksOf(d, feed) : [], stopsUnread: stops === null, stops: stops ?? [], shift: view.shift, mtrTo: run.mtrTo,
    lines: view.lines.filter((l) => lines.includes(l.line)),
    machines: records ? dayMachines([...(log?.entries ?? []), ...(log?.extra ?? [])], own, days, (m) => centres.get(m.toLowerCase()) ?? "", stops ?? []) : [],
    waiting: waitingOf(run).filter((w) => lines.includes(w.line)).sort((a, b) => b.pieces - a.pieces),
    depts: deptRows(d, lines, { run, feed, owed, facts, offDays: await offDaysNow() }),
  };
}

/** What stands outside the orders over some days, a row a paper row (R012, ADR 0090); the pieces over the orders each
 *  with the BoMs that could still take them (#1398). */
export async function outsideFeed(from: string, to: string): Promise<OutsideRow[]> {
  const log = await logView(from, to);
  const rows = [...(log?.entries ?? []), ...(log?.extra ?? [])].flatMap((e) => { const kind = outsideOf(e); return kind === null ? [] : [{ e, kind }]; });
  const over = rows.filter((x) => x.kind === "beyond"), fits = await looseFits(to, over.map(({ e }) => ({ line: e.line, bom: e.bom || e.fg, component: e.part, stage: String(planStageOf(e.stage)), parts: partNos(e.partsNo) ?? [] })));
  const run = over.length ? await engineTracker(to) : null, bomOf = run && planBomOf(run, to), planned = new Set(run ? bomsOnPlan(run, to).map((b) => `${b.line}|${b.bom}`) : []);
  const homeOf = (e: Parameters<BomOf>[0]) => { const at = bomOf?.(e); return at && planned.has(`${at.line}|${at.bom}`) ? at : null; };
  return rows.map(({ e, kind }): OutsideRow => ({
    id: e.id, day: e.day, shift: e.shift, line: e.line, stage: e.stage, machine: machineName(e.machine), what: componentName(e.part) || "Not named", unit: e.bom || e.fg, kind, n: isExtraRow(e) ? e.qty ?? 0 : e.went?.outside ?? 0, sheets: isExtraRow(e) && inSheets(e), mo: e.placedMo || e.mo, note: e.note, recording: e.recording,
    ...(kind === "beyond" ? { home: homeOf(e), fits: fits[over.findIndex((x) => x.e.id === e.id)].map((f) => ({ ...f, home: homeOf({ line: e.line, bom: e.line === "TR" ? f.bom : "", fg: f.bom, mo: f.mo, placedMo: f.mo }) ?? { line: e.line, bom: f.bom } })), whole: (e.went?.orders ?? 0) === 0, entry: e } : {}),
  }));
}
