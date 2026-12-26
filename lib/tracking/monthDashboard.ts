// The Dashboard (#1320, ADR 0140; R022 to R025, docs/system.md): will the month's plan finish, and what holds it. Its
// figures are the engine's and the stored facts'; what stands here once is how they are laid beside each other: the even
// road to the plan, the month's end at the pace, a station's queue, and the finding each part is headed with. Pure.
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, LINE_UNIT, LINE_WORD, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { MB_WSTEPS } from "@/lib/domain/rules/routing";
import type { Station } from "@/lib/domain/stationList";
import type { TrendLine } from "./dashboardTrend";
import { joined, planGap, type DecidePlan } from "./decideFirst";
import type { MachineRow } from "./machineDays";

const n = formatFigure, some = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- the month's plan ----------

/** A line's plan of the month as Today reads it, with the units planned. */
export interface LinePlan extends DecidePlan { planned: number }
export type RoadState = "none" | "finished" | "short" | "finishes" | "unknown";
export interface PlanRoad {
  line: ProductLine; month: string; planned: number; done: number; left: number; workDays: number; state: RoadState;
  /** Units a working day: what the line finished over its last recorded days, and what the plan needs now (null = no working day is left). */
  pace: number | null; needs: number | null;
  /** The units of the plan done by the month's end at the pace, never over the plan (R023). */ end: number | null;
  /** A figure for each day of the month: done to date, done at the pace from the day on, and the even road (R022). */
  finished: (number | null)[]; expected: (number | null)[]; needed: (number | null)[];
}

/** `days` = every day of the month; `day` = the day on the page; `done` = the plan's units done to date as of a day's own
 *  run; `works` = a working day. The day itself reads the plan as it stands on the page. */
export function planRoad(p: LinePlan, days: readonly string[], day: string, done: ReadonlyMap<string, number>, works: (day: string) => boolean): PlanRoad {
  const now = Math.max(0, p.planned - p.left), pace = p.pace?.days ? p.pace.made / p.pace.days : null, all = days.filter(works).length;
  const cap = (x: number) => Math.min(p.planned, x), end = !p.planned ? null : p.workDays <= 0 ? now : pace === null ? null : cap(now + pace * p.workDays);
  let last: number | null = null, ahead = 0, passed = 0;
  const finished: PlanRoad["finished"] = [], expected: PlanRoad["expected"] = [], needed: PlanRoad["needed"] = [];
  for (const d of days) {
    if (works(d)) passed++;
    if (d > day && works(d)) ahead++;
    if (d <= day) last = d === day ? now : done.get(d) ?? last;
    finished.push(d <= day ? last : null);
    expected.push(d < day || pace === null ? null : cap(now + pace * ahead));
    needed.push(all ? (p.planned * passed) / all : null);
  }
  return {
    line: p.line, month: p.month, planned: p.planned, done: now, left: p.left, workDays: p.workDays, pace, end, needs: p.workDays > 0 ? p.left / p.workDays : null, finished, expected, needed,
    state: p.planned <= 0 ? "none" : p.left <= 0 ? "finished" : p.workDays <= 0 ? "short" : pace === null ? "unknown" : planGap(p) ? "short" : "finishes",
  };
}

/** What the plans of the lines come to. */
export function roadsTitle(roads: readonly PlanRoad[]): string {
  const plans = roads.filter((r) => r.state !== "none"), short = plans.filter((r) => r.state === "short"), month = plans[0]?.month.split(" ")[0];
  if (!plans.length) return "No line has a plan for this month";
  if (plans[0].workDays <= 0) {
    if (!short.length) return `Every ${month} plan is finished`;
    return short.length === plans.length && plans.length > 1 ? `No line finished its ${month} plan` : `The ${joined(short.map((r) => LINE_WORD[r.line]))} did not finish the ${month} plan`;
  }
  if (short.length === plans.length && plans.length > 1) return `At this pace no line finishes its ${month} plan`;
  if (short.length) return `At this pace the ${joined(short.map((r) => LINE_WORD[r.line]))} will not finish the ${month} plan`;
  return plans.some((r) => r.state === "unknown") ? `Too few recorded days to say how ${month} ends` : `Every ${month} plan finishes at this pace`;
}
/** Units a working day in words: "18", "less than 1". */
export const perDay = (x: number) => (x > 0 && x < 1 ? "less than 1" : n(x >= 10 ? Math.round(x) : Math.round(x * 10) / 10));

// ---------- the units finished a day ----------

/** The working days of the period with a target, and on how many the line reached it. A day with no paper of the line
 *  is not one it missed: it is left out here and told apart under the chart. */
export function dailyTitle(t: Pick<TrendLine, "line" | "points">): string {
  const days = t.points.filter((p) => p.target !== null && p.state !== "unrecorded"), hit = days.filter((p) => p.made !== null && p.made >= p.target!).length;
  return days.length ? `${LINE_NAME[t.line]} reached the target on ${n(hit)} of ${some(days.length, "working day")} with papers` : `${LINE_NAME[t.line]}: no working day with papers and a target`;
}

// ---------- the queue of each station ----------

export interface QueueStep { line: ProductLine; component: string; stage: string; waiting: number; daysToClear: number | null; worst?: boolean }
export interface StationQueue { line: ProductLine; stage: string; station: Station; /** "Transformers: welding", and as a phone has room for it. */ label: string; short: string; /** Working days to clear its longest component's queue at the pace (R024). */ days: number | null; /** That component, its units waiting, and the components of the whole station. */ component: string; units: number; waiting: number }
const STATION: Record<string, Station> = { pressing: "Pressing", bending: "Bending", welding: "Welding", "shot blasting": "ShotBlast", painting: "Painting", delivery: "Delivered" };

/** `ready` = the components a station has to work on as Orders counts them (R002), the one count of what waits; a station
 *  Orders has none for is left out. */
export type ReadyAt = ReadonlyMap<string, number>;
export const readyKey = (line: ProductLine, station: Station) => `${line}|${station}`;
/** A line's stations with work waiting, the longest first: a station is as slow as its slowest component. One with no
 *  pace for any of them comes last, its days not known. */
export function stationQueues(rows: readonly QueueStep[], lines: readonly ProductLine[], ready: ReadyAt): StationQueue[] {
  const by = new Map<string, QueueStep[]>();
  for (const r of rows) if (r.waiting > 0 && lines.includes(r.line) && STATION[r.stage.toLowerCase()]) by.set(`${r.line}|${r.stage}`, [...(by.get(`${r.line}|${r.stage}`) ?? []), r]);
  return [...by.values()].map((of): StationQueue => {
    const slow = [...of].sort((a, b) => (b.daysToClear ?? -1) - (a.daysToClear ?? -1) || b.waiting - a.waiting)[0], { line, stage } = slow;
    return { line, stage, station: STATION[stage.toLowerCase()], label: `${LINE_NAME[line]}: ${stage.toLowerCase()}`, short: `${line}: ${stage.toLowerCase()}`, days: slow.daysToClear, component: componentName(slow.component), units: slow.waiting, waiting: ready.get(readyKey(line, STATION[stage.toLowerCase()])) ?? 0 };
  }).filter((q) => q.waiting > 0).sort((a, b) => (b.days ?? -1) - (a.days ?? -1) || b.waiting - a.waiting);
}
export function queueTitle(queues: readonly StationQueue[]): string {
  const known = queues.filter((q) => q.days !== null), first = known[0];
  if (!first) return queues.length ? "No station has a pace to clear its queue at" : "Nothing waits between the stations";
  const longest = PRODUCT_LINES.flatMap((l) => known.find((q) => q.line === l) ?? []), same = longest.filter((q) => q.stage === first.stage);
  if (same.length > 1) return `${first.stage} is the longest queue on ${same.length === PRODUCT_LINES.length ? "the three" : "two"} lines`;
  return `The longest queue is ${first.stage.toLowerCase()} of the ${LINE_WORD[first.line]}: ${some(Math.round(first.days!), "working day")} of ${first.component}`;
}

// ---------- the departments ----------

/** The paper stages behind a department's figure: an LV panel's bending may be read off its cutting (ADR 0104), a meter box's
 *  welding has steps of its own, and its pressing is written as Pressing or as Bending on the press. */
export function deptStages(line: ProductLine, dept: string): string[] {
  if (dept === "Cutting / Bending" || (dept === "Bending" && line === "LV")) return ["Cutting", "Bending"];
  if (dept === "Pressing") return ["Pressing", "Bending"];
  return dept === "Welding" && line === "MB" ? ["Welding", ...MB_WSTEPS] : [dept];
}
/** What came in of a day: the paper rows by line, stage and machine, the departments ticked "No production", and the days
 *  the MTR has rows of. */
export interface CameIn { papers: readonly { day: string; line: string; stage: string; machine: string }[]; none: readonly { day: string; dept: string }[]; mtr: ReadonlySet<string> }
/** Whether a department's zero on a day is a real one: something of it came in, or it was ticked as having made nothing. */
export function zeroIsSaid(line: ProductLine, dept: string, day: string, came: CameIn): boolean {
  if (dept === "Delivery") return came.mtr.has(day);
  const stages = deptStages(line, dept).map((s) => s.toLowerCase()), press = /press/i;
  return came.none.some((z) => z.day === day && stages.includes(z.dept.trim().toLowerCase()))
    || came.papers.some((p) => p.day === day && p.line === line && stages.includes(p.stage.toLowerCase()) && (dept !== "Pressing" || press.test(p.stage) || press.test(p.machine)));
}

export interface DeptDay { day: string; group: string; dept: string; achieved: number | null }
export interface DeptRow { line: ProductLine; dept: string; label: string; short: string; /** Percent of the day's target (R006); null = a day off, no paper of it at all, or no target. */ values: (number | null)[]; /** The working days nothing of it came in. */ silent: number }
const LINE_OF: Record<string, ProductLine> = { TX: "TR", LV: "LV", MB: "MB" };

/** A row a department, a column a day of the period; days off are left empty. */
export function deptRows(cells: readonly DeptDay[], days: readonly string[], works: (day: string) => boolean, lines: readonly ProductLine[], came: CameIn): DeptRow[] {
  const by = new Map<string, { line: ProductLine; dept: string; of: Map<string, number | null>; silent: number }>();
  for (const c of cells) {
    const line = LINE_OF[c.group];
    if (!line || !lines.includes(line)) continue;
    const k = `${line}|${c.dept}`, row = by.get(k) ?? { line, dept: c.dept, of: new Map<string, number | null>(), silent: 0 };
    // the engine writes 0 for a day with a target, a paper or not: only what came in makes it a zero
    const said = c.achieved !== 0 || zeroIsSaid(line, c.dept, c.day, came);
    if (!said && works(c.day)) row.silent++;
    row.of.set(c.day, said ? c.achieved : null);
    by.set(k, row);
  }
  return [...by.values()].sort((a, b) => PRODUCT_LINES.indexOf(a.line) - PRODUCT_LINES.indexOf(b.line)).map((r) => ({
    line: r.line, dept: r.dept, label: `${LINE_NAME[r.line]}: ${r.dept.toLowerCase()}`, short: `${r.line}: ${r.dept.toLowerCase()}`, silent: r.silent,
    values: days.map((d) => { const x = works(d) ? r.of.get(d) ?? null : null; return x === null ? null : Math.round(x * 100); }),
  })).filter((r) => r.values.some((v) => v !== null));
}
/** The department with the most working days on which it finished nothing; with none, the one furthest under its target. */
export function deptTitle(rows: readonly DeptRow[]): string {
  const read = rows.map((r) => { const known = r.values.filter((v) => v !== null); return { word: r.dept === "Delivery" ? `Nothing of the ${LINE_WORD[r.line]} was delivered` : `${r.dept} of the ${LINE_WORD[r.line]} finished nothing`, label: `${r.dept} of the ${LINE_WORD[r.line]}`, known, none: known.filter((v) => v === 0).length }; }).filter((r) => r.known.length);
  if (!read.length) return "No department has a paper in these days";
  const most = [...read].sort((a, b) => b.none - a.none || b.none / b.known.length - a.none / a.known.length)[0];
  if (most.none) return `${most.word} on ${n(most.none)} of ${some(most.known.length, "working day")}`;
  const under = read.map((r) => ({ ...r, days: r.known.filter((v) => v! < 100).length })).sort((a, b) => b.days - a.days)[0];
  return under.days ? `${under.label} was under its target on ${n(under.days)} of ${some(under.known.length, "working day")}` : "Every department reached its target each working day";
}

// ---------- the machines ----------

export interface MachineSum { machine: string; centre: string; worked: number; pieces: (number | null)[]; usual: number | null; stood: number }
/** Each machine over the period: what stood longest first, then the days worked. */
export const machineSums = (rows: readonly MachineRow[]): MachineSum[] =>
  rows.map((m): MachineSum => ({ machine: m.machine, centre: m.centre, worked: m.days.filter((d) => d.pieces !== null).length, pieces: m.days.map((d) => d.pieces), usual: m.usual, stood: Math.round(m.stopped * 10) / 10 }))
    .filter((m) => m.worked > 0 || m.stood > 0).sort((a, b) => b.stood - a.stood || b.worked - a.worked || a.machine.localeCompare(b.machine, "en", { numeric: true }));
/** `stops` false = the stops could not be read, or are not the reader's to see. */
export function machineTitle(rows: readonly MachineSum[], stops: boolean): string {
  const all = rows.reduce((x, m) => x + m.stood, 0), first = rows[0];
  if (!rows.length) return "No paper names a machine in these days";
  if (!stops) return `${some(rows.length, "machine")} worked`;
  if (all <= 0) return "No machine stood in these days";
  const h = (x: number) => n(Math.round(x * 10) / 10);
  return first.stood >= all ? `${first.machine} alone stood, ${h(all)} hours` : `${first.machine} stood ${h(first.stood)} of the ${h(all)} hours lost`;
}

// ---------- the late orders ----------

export interface LateDay { day: string; line: ProductLine; late: number }
export interface LateLine { line: ProductLine; values: (number | null)[] }
/** The late orders at the end of each recorded day, a series a line that had any; a day with no paper has no figure. */
export function lateLines(rows: readonly LateDay[], days: readonly string[], recorded: ReadonlySet<string>, lines: readonly ProductLine[]): LateLine[] {
  const at = new Map(rows.map((r) => [`${r.line}|${r.day}`, r.late]));
  return lines.map((line) => ({ line, values: days.map((d) => (recorded.has(d) ? at.get(`${line}|${d}`) ?? 0 : null)) })).filter((l) => l.values.some((v) => v));
}
export function lateTitle(lines: readonly LateLine[], days: readonly string[]): string {
  const total = days.map((_, i) => (lines.some((l) => l.values[i] !== null) ? lines.reduce((x, l) => x + (l.values[i] ?? 0), 0) : null));
  const from = total.findIndex((v) => v !== null), to = total.findLastIndex((v) => v !== null);
  if (from < 0) return "No order was late in these days";
  const change = total[to]! - total[from]!, who = lines.length === 1 ? `late ${LINE_UNIT[lines[0].line]} order` : "late order";
  if (from === to) return upper(some(total[to]!, who));
  return change ? `${n(Math.abs(change))} ${change < 0 ? "fewer" : "more"} ${who}${Math.abs(change) === 1 ? "" : "s"} than on ${formatDayShort(days[from])}` : `As many ${who}s as on ${formatDayShort(days[from])}`;
}
