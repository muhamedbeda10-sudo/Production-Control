// The Plans page (#1325, ADR 0141; R022, R023, docs/system.md): will the month's plan finish, what is left of it by type,
// and which station holds it. Its figures are the engine's and the stored facts'; what stands here once is how they are
// laid beside each other, and the finding each part is headed with. Pure.
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import { LINE_NAME, LINE_UNIT, LINE_WORD, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import type { Station } from "@/lib/domain/stationList";
import { weeklyCoverage, type WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import { joined, planGap, type DecidePlan } from "./workRules";
import type { MonthPlan } from "./planHistory";

const n = formatFigure, some = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- the month's plan ----------

/** A line's plan of a month, with the units it planned. */
export interface LinePlan extends DecidePlan { planned: number }
export type RoadState = "none" | "finished" | "short" | "finishes" | "unknown";
/** The plan in a few words, as a report says it. */
export const ROAD_LABEL: Record<RoadState, string> = { none: "No plan", finished: "Finished", short: "Will not finish at this pace", finishes: "Finishes at this pace", unknown: "Too few recorded days to say" };
export interface PlanRoad {
  line: ProductLine; month: string; planned: number; done: number; left: number; workDays: number; state: RoadState;
  /** Units a working day: what the line finished over its last recorded days, and what the plan needs now (null = no working day is left). */
  pace: number | null; needs: number | null;
  /** The units of the plan done by the month's end at the pace, never over the plan (R022). */ end: number | null;
}
export function planRoad(p: LinePlan): PlanRoad {
  const done = Math.max(0, p.planned - p.left), pace = p.pace?.days ? p.pace.made / p.pace.days : null;
  return {
    line: p.line, month: p.month, planned: p.planned, done, left: p.left, workDays: p.workDays, pace, needs: p.workDays > 0 ? p.left / p.workDays : null,
    end: !p.planned ? null : p.workDays <= 0 ? done : pace === null ? null : Math.min(p.planned, done + pace * p.workDays),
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

/** The days of a plan's changes named one by one before they are only added up. */
const NAMED_DAYS = 2;
/** What was added to a month plan and cancelled in it, on one line: "82 orders: 27 added on 9 Dec, 4 on 18 Dec, 5 cancelled". */
export function planChanges(p: Pick<MonthPlan, "orders" | "days" | "changed" | "cancelled" | "later">): string {
  const added = p.days.flatMap((d) => { const x = d.moves.filter((m) => m.kind === "added" || m.kind === "moved").length; return x ? [{ day: d.day, x }] : []; }).sort((a, b) => a.day.localeCompare(b.day));
  const all = added.reduce((s, a) => s + a.x, 0);
  const said = [
    ...(added.length > NAMED_DAYS ? [`${n(all)} added on ${n(added.length)} days, the last on ${formatDayShort(added.at(-1)!.day)}`] : added.map((a, i) => `${n(a.x)} ${i ? "" : "added "}on ${formatDayShort(a.day)}`)),
    ...(p.changed ? [`${n(p.changed)} corrected`] : []), ...(p.cancelled ? [`${n(p.cancelled)} cancelled`] : []), ...(p.later ? [`${n(p.later)} came after this day`] : []),
  ];
  return `${some(p.orders, "order")}${said.length ? `: ${said.join(", ")}` : ", nothing changed since it came"}`;
}

// ---------- the queue of each station ----------

export interface QueueStep { line: ProductLine; component: string; stage: string; waiting: number; daysToClear: number | null }
export interface StationQueue { line: ProductLine; stage: string; station: Station; /** "Transformers, welding", and as a phone has room for it. */ label: string; short: string; /** Working days to clear its longest component's queue at the pace (R023). */ days: number | null; /** That component, its units waiting, and the components of the whole station. */ component: string; /** As Orders names it, to find it there. */ find: string; units: number; waiting: number }
const STATION: Record<string, Station> = { pressing: "Pressing", bending: "Bending", welding: "Welding", "shot blasting": "ShotBlast", painting: "Painting", delivery: "Delivered" };

/** `ready` = the components a station has to work on as Orders counts them (R008), the one count of what waits; a station
 *  Orders has none for is left out. */
export type ReadyAt = ReadonlyMap<string, number>;
export const readyKey = (line: ProductLine, station: Station) => `${line}|${station}`;
/** A line's stations with work waiting, the longest first: a station is as slow as its slowest component. One with no
 *  pace for any of them comes last, its days not known. */
export function stationQueues(rows: readonly QueueStep[], lines: readonly ProductLine[], ready: ReadyAt): StationQueue[] {
  const by = new Map<string, QueueStep[]>();
  for (const r of rows) if (r.waiting > 0 && lines.includes(r.line) && STATION[r.stage.toLowerCase()]) by.set(`${r.line}|${r.stage}`, [...(by.get(`${r.line}|${r.stage}`) ?? []), r]);
  return [...by.values()].map((of): StationQueue => {
    const slow = [...of].sort((a, b) => (b.daysToClear ?? -1) - (a.daysToClear ?? -1) || b.waiting - a.waiting)[0], { line, stage } = slow, at = STATION[stage.toLowerCase()];
    // a transformer's painting takes its shot blast too in the facts, and Orders has a station for each: the days open the one with the most work
    const [blast, own] = [at === "Painting" ? ready.get(readyKey(line, "ShotBlast")) ?? 0 : 0, ready.get(readyKey(line, at)) ?? 0], station = blast > own ? "ShotBlast" : at, name = blast ? "blasting and painting" : stage.toLowerCase();
    return { line, stage, station, label: `${LINE_NAME[line]}, ${name}`, short: `${line}, ${name}`, days: slow.daysToClear, component: componentName(slow.component), find: componentName(slow.component).replace(/^Arrester Bracket$/i, "Arrester"), units: slow.waiting, waiting: own + blast };
  }).filter((q) => q.waiting > 0).sort((a, b) => (b.days ?? -1) - (a.days ?? -1) || b.waiting - a.waiting);
}
export function queueTitle(queues: readonly StationQueue[]): string {
  const known = queues.filter((q) => q.days !== null), first = known[0];
  if (!first) return queues.length ? "No station has a pace to clear its queue at" : "Nothing waits between the stations";
  const longest = PRODUCT_LINES.flatMap((l) => known.find((q) => q.line === l) ?? []), same = longest.filter((q) => q.stage === first.stage);
  if (same.length > 1) return `${first.stage} is the longest queue on ${same.length === PRODUCT_LINES.length ? "the three" : "two"} lines`;
  return `The longest queue is ${first.stage.toLowerCase()} of the ${LINE_WORD[first.line]}: ${some(Math.round(first.days!), "working day")} of ${first.component.toLowerCase()}`;
}

// ---------- the week ----------

/** The week in work: how much of its sheet is finished, the rows left from earlier weeks still open, and the days that
 *  passed with rows still open. Read off the Weekly plan's own rows. */
export interface WeekSays { week: number; asked: number; finished: number; carried: number; passed: { day: string; open: number }[] }
export function weekSays(p: WeeklyPlanTracker | null): WeekSays | null {
  if (!p || p.planNo === null) return null;
  const open = (d: WeeklyPlanTracker["days"][number]) => d.rows.filter((r) => (weeklyCoverage(r, "finish") ?? 1) < 1).length, left = (d: WeeklyPlanTracker["days"][number]) => d.iso.endsWith("-balance");
  return {
    week: p.planNo, asked: p.req, finished: p.covered, carried: p.days.filter(left).reduce((s, d) => s + open(d), 0),
    passed: p.days.filter((d) => d.isPast && !left(d)).map((d) => ({ day: d.label.split(" ")[0], open: open(d) })).filter((d) => d.open > 0),
  };
}
export const weekTitle = (w: WeekSays) => (w.asked > 0 ? `Week ${w.week} finished ${formatPercent(w.finished / w.asked)} of its sheet` : `Week ${w.week} asks for nothing`);

// ---------- the late orders ----------

export interface LateDay { day: string; line: ProductLine; late: number }
export interface LateLine { line: ProductLine; values: (number | null)[] }
/** The late orders at the end of each recorded day, a series a line that had any; a day with no paper has no figure. */
export function lateLines(rows: readonly LateDay[], days: readonly string[], recorded: ReadonlySet<string>, lines: readonly ProductLine[]): LateLine[] {
  const at = new Map(rows.map((r) => [`${r.line}|${r.day}`, r.late]));
  return lines.map((line) => ({ line, values: days.map((d) => (recorded.has(d) ? at.get(`${line}|${d}`) ?? 0 : null)) })).filter((l) => l.values.some((v) => v));
}
export function lateTitle(lines: readonly LateLine[], days: readonly string[], recorded = true): string {
  if (!recorded) return "No day of this month is recorded yet";
  const total = days.map((_, i) => (lines.some((l) => l.values[i] !== null) ? lines.reduce((x, l) => x + (l.values[i] ?? 0), 0) : null));
  const from = total.findIndex((v) => v !== null), to = total.findLastIndex((v) => v !== null);
  if (from < 0) return "No order was late this month";
  const change = total[to]! - total[from]!, who = lines.length === 1 ? `late ${LINE_UNIT[lines[0].line]} order` : "late order";
  if (from === to) return upper(some(total[to]!, who));
  return change ? `${n(Math.abs(change))} ${change < 0 ? "fewer" : "more"} ${who}${Math.abs(change) === 1 ? "" : "s"} than on ${formatDayShort(days[from])}` : `As many ${who}s as on ${formatDayShort(days[from])}`;
}
