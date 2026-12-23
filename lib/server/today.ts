import "server-only";
import { closestToFinished, lateByHeld, type BoardRow, type LateHeld } from "@/lib/domain/orderBoard";
import { manHours } from "@/lib/domain/attendanceFigures";
import { serialOf } from "@/lib/domain/dates";
import { stopsPareto } from "@/lib/domain/downtime";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { formatFigure } from "@/lib/domain/format";
import type { How } from "@/lib/domain/how";
import type { NavCounts } from "@/lib/domain/appNav";
import type { PageShift } from "@/lib/domain/pageDay";
import { round1 } from "@/lib/domain/shifts";
import { cellNum } from "@/lib/tracking/cells";
import { dashView, type DashLine } from "@/lib/tracking/dashboard";
import type { TrendPoint } from "@/lib/tracking/dashboardTrend";
import { noteSaysDone } from "@/lib/tracking/delays";
import { attendanceRecords } from "@/lib/tracking/engine/inputs/tables";
import { reviewCounts, type ReviewKind } from "@/lib/tracking/logReview";
import { papersOfDayOf, type MissingPaper } from "@/lib/tracking/papersNudge";
import type { ReadinessStatus } from "@/lib/tracking/reportReadiness";
import { NO_REASON, reasonOf } from "@/lib/tracking/managementReport";
import { linePiles, pilesHow, type LinePiles } from "@/lib/tracking/waitingPiles";
import { getClosingWaits } from "./closeout";
import { dashboardTrendOf } from "./dashboardTrend";
import { dayReadiness } from "./dayReadiness";
import { stopHoursIn } from "./downtime";
import { getShiftHours } from "./data";
import { boardOfRun } from "./orderBoard";
import { engineTracker, logView, papersOfDay, reportFor } from "./tracking";

// Today (#1256): the four steps of the day, where the work is waiting, the late orders and the shift. Every figure is
// one the old Dashboard, Plan Tracker, Log or Production report already reads; this only gathers them.

const DASH: Record<ProductLine, DashLine> = { TR: "TX", LV: "LV", MB: "MB" };

export interface DaySteps {
  papers: { expected: number; received: number; missing: MissingPaper[] } | null;
  rows: { total: number; look: number; kinds: { kind: ReviewKind; count: number }[] };
  report: { status: ReadinessStatus; blocked: number; warnings: number };
  toLog: number;
}

/** The day's papers in the shift picked (the other shift's chip = expected none); null when they could not be read. */
async function papersIn(day: string, shift: PageShift) {
  const chips = await papersOfDay(day).catch(() => null);
  return chips && papersOfDayOf(day, shift === "full" ? chips : chips.map((c) => ({ ...c, [shift === "day" ? "night" : "day"]: "none" as const })));
}

/** The counts beside the pages' names in the top bar: the late orders, the papers missing, the rows to log. One that
 *  cannot be read is left out. */
export async function navCounts(day: string, shift: PageShift): Promise<NavCounts> {
  const [run, papers, waits] = await Promise.all([engineTracker(day).catch(() => null), papersIn(day, shift), getClosingWaits().catch(() => null)]);
  return {
    late: run ? PRODUCT_LINES.reduce((n, line) => n + boardOfRun(run, line, day).board.rows.filter((r) => r.late).length, 0) : undefined,
    missing: papers?.missing.length, toLog: waits?.filter((w) => w.waiting > 0).length,
  };
}

/** The day's four steps: papers in, rows to check, the report, the handover. */
export async function daySteps(day: string, shift: PageShift, now = new Date()): Promise<DaySteps> {
  const [p, log, ready, waits] = await Promise.all([papersIn(day, shift), logView(day, day), dayReadiness(day, shift, now), getClosingWaits().catch(() => [])]);
  // the voided rows count nowhere, here as on Records (#1270)
  const rows = [...(log?.entries ?? []), ...(log?.extra ?? [])].filter((e) => !e.voided && (shift === "full" || e.shift.toLowerCase() === shift));
  // a paper a person marked reviewed is checked: its rows wait for nobody
  const open = rows.filter((e) => e.recording === null || !log?.reviewed[e.recording]);
  const counts = reviewCounts(open);
  return {
    papers: p && { expected: p.expected, received: p.received, missing: p.missing },
    rows: { total: rows.length, look: counts.rows, kinds: counts.kinds },
    report: { status: ready.status, blocked: ready.items.filter((i) => i.level === "blocked").length, warnings: ready.items.filter((i) => i.level === "review").length },
    toLog: waits.filter((w) => w.waiting > 0).length,
  };
}

export interface TodayLine extends LinePiles {
  line: ProductLine; open: number; late: number;
  /** Units made on the day in the shift picked; null = the day has no paper of the line. */
  made: number | null; target: number | null;
  /** How the units made and the line's piles are worked out. */ madeHow: How; pilesHow: How;
  trend: TrendPoint[];
}
export interface LateOrder extends Pick<BoardRow, "mo" | "bom" | "kva" | "left" | "required" | "daysLate" | "held" | "heldPart" | "progress"> {
  line: ProductLine; note: string; says: boolean;
}
export interface TodayView {
  lines: TodayLine[];
  late: { total: number; byLine: Record<ProductLine, number>; held: LateHeld[]; closest: LateOrder[]; reasons: { reason: string; count: number }[] };
  shift: { present: number; absent: number; stopHours: number | null; machines: number; supplied: number; manHours: number; how: Record<"present" | "absent" | "stops" | "machines" | "supplied" | "manHours", How> } | null;
}

/** How a line's units made are worked out; the two shifts are said where they add up to the figure. */
function madeHow(made: number | null, L: { madeDay: number; madeNight: number } | undefined, shift: PageShift): How {
  const both = shift === "full" && made !== null && !!L && L.madeDay + L.madeNight === made;
  return {
    counts: "Whole units the day's papers finished: every part of the unit through its last stage here.",
    lines: both ? [{ label: "Day shift", value: formatFigure(L.madeDay) }, { label: "Night shift", value: formatFigure(L.madeNight) }, { label: "Made", value: formatFigure(made) }] : undefined,
    rule: "A unit only the MTR shows as supplied is not made on the day. The target is the line's own for a working day, kept in Setup.", source: "Shift papers",
  };
}

/** How the shift's figures are worked out. */
function shiftHow(d: { present: number; presentTR: number; presentLV: number }, h: { present: number; overtime: number; total: number }, hrs: { short: number; overtime: number }): NonNullable<TodayView["shift"]>["how"] {
  const source = "Attendance papers";
  return {
    present: { counts: "Workers the attendance papers give as present.", lines: [{ label: "Transformers", value: formatFigure(d.presentTR) }, { label: "Panels and meter boxes", value: formatFigure(d.presentLV) }, { label: "Present", value: formatFigure(d.present) }], source },
    absent: { counts: "Workers the attendance papers give as absent, all departments.", source },
    stops: { counts: "Hours the machines were stopped on the day, both shifts. Planned maintenance is left out.", source: "Machine stops" },
    machines: { counts: "Machines and stations with at least one production row, each counted once.", source: "Shift papers" },
    supplied: { counts: "Pieces on the MTR rows dated the day. The MTR has no shift: it is the whole day.", source: "MTR sheet" },
    manHours: {
      counts: "Hours worked by everyone the attendance papers give as present.",
      lines: [{ label: `${formatFigure(h.present)} present × ${formatFigure(hrs.short)} h`, value: formatFigure(round1(h.present * hrs.short)) }, { label: `${formatFigure(h.overtime)} on overtime × ${formatFigure(hrs.overtime)} h`, value: formatFigure(round1(h.overtime * hrs.overtime)) }, { label: "Man-hours", value: formatFigure(Math.round(h.total)) }], source,
    },
  };
}

/** An order's delay reason and its recovery plan in a few words; a plan that says done is said beside it instead. */
const noteWords = (r: Pick<BoardRow, "reason" | "recovery">, says: boolean): string => [reasonOf(r), says ? "" : r.recovery].filter(Boolean).join(": ");

export async function todayView(day: string, shift: PageShift, now = new Date()): Promise<TodayView | null> {
  const [run, rep, trend, stops, hrs] = await Promise.all([
    engineTracker(day), reportFor(day, shift), dashboardTrendOf(day),
    stopHoursIn(day, day, now).catch(() => null), getShiftHours(),
  ]);
  if (!run || !rep) return null;
  const rd = serialOf(day), recorded = rd !== null && rep.rd === rd;
  const own = dashView(rep.out, null);
  // the piles are of the run the Orders page reads, so the two pages are of one moment
  const state = { lines: run.dashboard, stages: run.stages };
  const boards = PRODUCT_LINES.map((line) => boardOfRun(run, line, day).board.rows.map((r) => ({ ...r, line })));
  const rows = boards.flat(), late = rows.filter((r) => r.late);
  const reasons = new Map<string, number>();
  for (const r of late) { const k = reasonOf(r); reasons.set(k, (reasons.get(k) ?? 0) + 1); }
  const att = recorded ? attendanceRecords(rep.inp.att).filter((a) => typeof a.date === "number" && Math.floor(a.date) === rd && (shift === "full" || String(a.shift ?? "").trim().toLowerCase() === shift)) : [];
  const sum = (k: "present" | "overtime") => att.reduce((t, a) => t + (cellNum(a[k]) ?? 0), 0);
  const people = { present: sum("present"), overtime: sum("overtime") }, hours = { ...people, total: manHours(people, hrs.short, hrs.overtime) };
  return {
    lines: PRODUCT_LINES.map((line, i): TodayLine => {
      const key = DASH[line], L = own.lines.find((l) => l.key === key), points = trend?.find((t) => t.line === line)?.points ?? [];
      const today = points.at(-1), has = today?.day === day && today.made !== null, piles = linePiles(state, key);
      const made = !has ? null : shift === "day" ? L?.madeDay ?? 0 : shift === "night" ? L?.madeNight ?? 0 : today.made;
      return {
        ...piles, pilesHow: pilesHow(piles), madeHow: madeHow(made, L, shift), line, open: boards[i].length, late: boards[i].filter((r) => r.late).length,
        made, target: today?.target ?? null, trend: points,
      };
    }),
    late: {
      total: late.length, byLine: Object.fromEntries(PRODUCT_LINES.map((l) => [l, late.filter((r) => r.line === l).length])) as Record<ProductLine, number>,
      held: lateByHeld(late),
      closest: closestToFinished(rows).map((r): LateOrder => {
        const { mo, bom, kva, left, required, daysLate, held, heldPart, line, progress } = r, says = noteSaysDone({ reason: r.reason, action: r.recovery });
        return { mo, bom, kva, left, required, daysLate, held, heldPart, line, progress, says, note: noteWords(r, says) };
      }),
      reasons: [...reasons].map(([reason, count]) => ({ reason: reason === NO_REASON ? "No reason given" : reason, count })).sort((a, b) => b.count - a.count),
    },
    shift: recorded ? {
      present: own.day.present, absent: own.day.absent, stopHours: stops ? round1(stopsPareto(stops).unplannedH) : null, machines: own.day.machines, supplied: own.day.supplied,
      manHours: Math.round(hours.total), how: shiftHow(own.day, hours, hrs),
    } : null,
  };
}
