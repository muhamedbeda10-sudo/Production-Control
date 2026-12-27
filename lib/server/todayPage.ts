import "server-only";
import { componentName } from "@/lib/domain/componentName";
import { addDaysISO, monthTitle, shiftMonthISO } from "@/lib/domain/dateSlicer";
import { serialOf } from "@/lib/domain/dates";
import { downtimeLabel } from "@/lib/domain/downtime";
import { LINE_NAME, PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import { stationListOf } from "@/lib/domain/stationList";
import { cellNum, cellText } from "@/lib/tracking/cells";
import { decideFirst, kindRows, looseOf, PACE, STOOD, type DecideOrder, type DecidePieces, type DecidePlan, type DecideReady, type DecideWait, type Decision, type KindRow } from "@/lib/tracking/decideFirst";
import { deliveryRiskOf } from "@/lib/tracking/deliveryRisk";
import { LOG_COLS, type TrackOutput } from "@/lib/tracking/engine";
import { doneByLine } from "@/lib/tracking/engineJobs";
import { workingDays } from "@/lib/tracking/kpis";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import { lineOfLog } from "@/lib/tracking/recordingLog";
import { machineSides, wentOf } from "@/lib/tracking/rowPlaces";
import { stopHoursIn } from "./downtime";
import { paintedOf } from "./handoverPage";
import { boardOfRun } from "./orderBoard";
import { lateList, wordsOf } from "./ordersByStation";
import { daySteps, todayView, type DaySteps, type TodayLine, type TodayView } from "./today";
import { doneOnRecordedDay, engineTracker, logView, paperDay, recordedDays, reportFor, type TrackerRun } from "./tracking";

// The new Today page's feed (ADR 0134): the day's steps, what to decide first over the three lines (R016 to R020) and
// each line by its types. Every figure is the one the page it opens shows; the rules are in lib/tracking/decideFirst.ts.

export interface TodayLineRow { line: ProductLine; planned: number; made: number; left: number; late: number; finished: TodayLine; kinds: KindRow[] }
export interface TodayPage { steps: DaySteps; painted: { orders: number; pieces: number } | null; rows: Decision[]; lines: TodayLineRow[]; shift: TodayView["shift"]; mtrTo: string | null;
  /** The pieces that wait for a missing part, a component of an order a row, the most first. */ waiting: DecideWait[];
  /** The stops could not be read, so no machine that stood is named. */ stopsUnread: boolean;
}

/** The day's own pieces that stand on nothing (R021). */
function nothingOf(run: TrackerRun, day: string): DecidePieces[] {
  const rd = serialOf(day);
  return run.log.flatMap((c, n): DecidePieces[] => {
    const at = c[LOG_COLS.date], qty = cellNum(c[LOG_COLS.qty]), line = lineOfLog(c, run.checks[n]?.line);
    if (typeof at !== "number" || Math.floor(at) !== rd || !qty || !line) return [];
    const { nothing } = wentOf(run.checks[n], recordedPieces({ qty, partsNo: cellText(c[LOG_COLS.partsNo]) }) ?? qty);
    return nothing ? [{ line, mo: cellText(c[LOG_COLS.mo]), part: componentName(cellText(c[LOG_COLS.part])), pieces: nothing }] : [];
  });
}
/** What stands on the orders with no whole unit to show for it, a component a row: the Parts window's own loose pieces. */
function waitingOf(run: TrackerRun): DecideWait[] {
  return run.parts.flatMap((o) => {
    const line = screenLineOf(o.line);
    return !line ? [] : o.components.flatMap((c) => looseOf({ line, mo: o.mo, part: componentName(c.component), stages: c.stages.map((x) => ({ ...x, parts: x.parts.map((p) => ({ key: `${p.no}|${p.name}`, done: p.done, perUnit: p.perUnit })) })) }) ?? []);
  });
}
/** What each line finished over its last recorded days up to the day: its units done then, less those done before them. */
async function paceOf(day: string, now: Promise<TrackOutput | null>): Promise<Partial<Record<ProductLine, DecidePlan["pace"]>>> {
  const days = ((await recordedDays()) ?? []).filter((x) => x <= serialOf(day)!), before = days[PACE], [was, out] = await Promise.all([before === undefined ? null : doneOnRecordedDay(before), now]), done = out && doneByLine(out);
  return was && done ? Object.fromEntries(PRODUCT_LINES.map((l) => [l, { made: Math.max(0, (done[l] ?? 0) - (was[l] ?? 0)), days: PACE }])) : {};
}

/** A line's orders and stations of the run, as "Decide first" reads them. */
function lineFeed(run: TrackerRun, line: ProductLine, d: PageDay, words: ReturnType<typeof wordsOf>, expected: ReadonlyMap<string, string>) {
  const { board } = boardOfRun(run, line, d.day);
  const orders = board.rows.filter((r) => r.required > 0 && r.held !== "closed").map((r): DecideOrder => {
    const late = words.get(r.mo.toUpperCase()) ?? null;
    return { line, mo: r.mo, kind: r.kva || "Not written", month: r.months[0] ?? "", required: r.required, made: r.made, left: r.left, held: r.held, late, expected: late ? null : expected.get(r.mo.toUpperCase()) ?? null, due: r.due };
  });
  const ready = stationListOf(board, words).rows.filter((r) => r.late).map((r): DecideReady => ({ line, mo: r.mo, station: r.station, ready: r.ready }));
  return { orders, ready };
}

const unitWord = (line: ProductLine, kind: string) => (line === "TR" && /^\d/.test(kind) ? `${kind} kVA` : kind);

/** What the person may open: the lines whose orders they see, the records, the floor's stops. */
export interface TodaySees { lines: readonly ProductLine[]; records: boolean; floor: boolean }

/** What the person may not open is not named. Null while nothing is recorded. */
export async function todayPage(d: PageDay, { lines, records, floor }: TodaySees, now = new Date()): Promise<TodayPage | null> {
  const asOf = await paperDay(d.day);
  const own = reportFor(asOf, "full"), out = own.then((r) => r?.out ?? null);
  out.catch(() => {}); // its failure is own's, handled below
  const [run, rep, pace, steps, view, late, log, painted, stops] = await Promise.all([
    engineTracker(d.day), own, paceOf(d.day, out), daySteps(d.day, d.shift, now), todayView(d.day, d.shift, now), lateList(d.day), logView(d.day, d.day), paintedOf(d.day),
    stopHoursIn(addDaysISO(d.day, 1 - STOOD.days), d.day, now).catch(() => null),
  ]);
  if (!run || !rep || !view || !late) return null;
  const risk = deliveryRiskOf(rep.out, serialOf(d.day)), offDays = String(rep.inp.settings.offDays ?? "");
  const feeds = lines.map((line) => lineFeed(run, line, d, wordsOf(late.filter((o) => o.line === line)), new Map(risk.byLine[line].map((o) => [o.mo.toUpperCase(), o.projected]))));
  const orders = feeds.flatMap((f) => f.orders), month = monthTitle(d.day), end = addDaysISO(shiftMonthISO(d.day, 1), -1);
  const plans = lines.map((line): DecidePlan => ({
    line, month, left: orders.filter((o) => o.line === line && o.month === month).reduce((n, o) => n + o.left, 0),
    workDays: d.day < end ? workingDays(addDaysISO(d.day, 1), end, offDays, serialOf) : 0,
    pace: pace[line] ?? null,
  }));
  const waiting = waitingOf(run).filter((w) => lines.includes(w.line)).sort((a, b) => b.pieces - a.pieces);
  const machines = !records ? [] : machineSides([...(log?.entries ?? []), ...(log?.extra ?? [])]).filter((m) => m.machine !== "No machine written");
  return {
    steps, waiting, stopsUnread: floor && stops === null, painted: painted && { orders: painted.rows.length, pieces: painted.rows.reduce((n, o) => n + o.pieces, 0) }, shift: view.shift, mtrTo: run.mtrTo,
    rows: decideFirst({
      day: d.day, lines, names: LINE_NAME, unit: unitWord, orders, ready: feeds.flatMap((f) => f.ready), plans, nothing: records ? nothingOf(run, d.day) : [], waiting,
      stops: (floor && stops ? stops : []).map((x) => ({ machine: x.machine, hours: x.hours, why: x.reason?.trim() || downtimeLabel(x.reasonCode, x.reason) })),
      machines: machines.map((m) => ({ machine: m.machine, on: m.on, pieces: m.beyond + m.other.pieces, sheets: m.other.sheets })),
    }),
    lines: view.lines.filter((l) => lines.includes(l.line)).map((l): TodayLineRow => {
      const mine = orders.filter((o) => o.line === l.line), whole = boardOfRun(run, l.line, d.day, true).board.rows, sum = (k: "required" | "made" | "left") => whole.reduce((n, r) => n + r[k], 0);
      return { line: l.line, planned: sum("required"), made: sum("made"), left: sum("left"), late: mine.filter((o) => o.late).length, finished: l, kinds: kindRows(mine) };
    }),
  };
}
