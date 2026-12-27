// How a glance (lib/domain/look.ts) is put together out of what the pages already read. Pure: its figures come in worked
// out, only their choice and their words are made here.
import type { Glance, LookDays, LookTone } from "@/lib/domain/look";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { NEED_STAGES, type NeedRow } from "./orderNeeds";
import { furthestBehind, orderSentence, saysOf, type Expected } from "./orderSays";
import type { PlanRoad } from "./planRoads";
import { perDay } from "./planRoads";

const n = formatFigure;
export const manyOf = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;
/** The components drawn before the rest are only counted. */
export const ROAD_ROWS = 5;
const SHORT: Record<string, string> = { Cut: "Cut", Press: "Press", Bend: "Bend", Weld: "Weld", Blast: "Blast", Paint: "Paint", Delivered: "Sent" };

/** An order's way through its stations, the component that holds it first. */
export function roadOf(needs: readonly NeedRow[]): Glance["road"] {
  const worst = furthestBehind(needs), stages = NEED_STAGES.filter((s) => needs.some((r) => r.stages.some((x) => x.stage === s)));
  const order = [...needs].filter((r) => r.need > 0).sort((a, b) => Number(b === worst) - Number(a === worst) || b.left / b.need - a.left / a.need);
  if (!order.length || !stages.length) return undefined;
  return {
    stages: stages.map((s) => SHORT[s]), more: Math.max(0, order.length - ROAD_ROWS),
    rows: order.slice(0, ROAD_ROWS).map((r) => ({ name: r.name, worst: r === worst, cells: stages.map((s) => { const at = r.stages.find((x) => x.stage === s); return at ? { done: Math.min(at.done, r.need), need: r.need, holds: r.left > 0 && r.holds === s } : null; }) })),
  };
}

/** What an order says first, and what holds it. */
export function orderWords(f: { ordered: number; left: number }, needs: readonly NeedRow[], expected: Record<string, Expected>, daysLate: number | null): { lead: string; tone: LookTone; holds?: string; expected: string | null } {
  const top = furthestBehind(needs), days = needs.filter((r) => r.left > 0).map((r) => expected[r.key]?.day ?? null);
  return {
    lead: orderSentence(f, needs, expected, daysLate).lead, tone: daysLate ? "danger" : f.left > 0 ? "warning" : "success",
    ...(top ? { holds: `${top.name}: ${saysOf(top).replace(/^./, (c) => c.toLowerCase())}` } : {}),
    // one component with no pace leaves the whole order's day unknown
    expected: days.length && days.every((d) => d !== null) ? days.reduce((a, d) => (d! > a! ? d : a)) : null,
  };
}

/** The pieces of a day beside a machine's usual one. */
export function usualWords(pieces: number | null, usual: number | null): { lead: string; tone?: LookTone } {
  if (pieces === null) return { lead: "Nothing written that day" };
  if (!usual) return { lead: `${manyOf(pieces, "piece")} that day. Too few worked days for a usual one` };
  const share = Math.round((pieces / usual) * 100);
  return { lead: `${manyOf(pieces, "piece")} that day, ${n(share)}% of a usual ${n(Math.round(usual))}`, tone: share < 50 ? "danger" : share >= 100 ? "success" : "warning" };
}

/** Whether a line's plan of the month finishes, in one sentence. */
export function roadWords(r: PlanRoad): { lead: string; tone?: LookTone } {
  if (r.state === "none") return { lead: `No order of it is on the plan of ${r.month}` };
  if (r.left <= 0) return { lead: `Every unit of the ${r.month} plan is made`, tone: "success" };
  if (r.needs === null) return { lead: `${n(r.left)} left and no working day of the month`, tone: "danger" };
  return { lead: `${n(r.left)} left in ${manyOf(r.workDays, "working day")}: needs ${perDay(r.needs)} a day${r.pace === null ? "" : `, makes ${perDay(r.pace)}`}`, tone: r.state === "short" ? "danger" : r.state === "finishes" ? "success" : undefined };
}

/** What each recorded day added to units counted to date: the day's own less the day's before, never under zero. The first
 *  day has none before it and is left out. */
export function addedByDay(toDate: readonly { day: string; done: number }[]): { day: string; n: number }[] {
  return toDate.slice(1).map((x, i) => ({ day: x.day, n: Math.max(0, x.done - toDate[i].done) }));
}

/** Bars worth drawing: at least one day has a figure over zero. */
export const drawnDays = (d: LookDays): LookDays[] => (d.days.some((x) => (x.n ?? 0) > 0) ? [d] : []);
export const lastPaper = (x: { day: string; stage: string; machine: string; pieces: number }): string => `${formatDayShort(x.day)}: ${n(x.pieces)} at ${[x.stage.toLowerCase(), x.machine].filter(Boolean).join(", ")}`;
