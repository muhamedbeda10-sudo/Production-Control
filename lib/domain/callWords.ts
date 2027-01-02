// The words of Orders' first page (#1463): its one sentence, the stations of the strip, which orders of a station come
// first, and the list to send to it. Over the page's own groups (orderCalls.ts), no figure of its own. Pure.
import { formatDayShort, formatFigure } from "./format";
import type { ProductLine } from "./lines";
import type { CallGroup, CallRow, CallTo } from "./orderCalls";

/** The stations in the order the work goes through them, and their names. */
export const CALL_STATION: Record<CallTo, string> = {
  start: "Not started", Cut: "Cutting", Pressing: "Pressing", Bending: "Bending", Welding: "Welding", ShotBlast: "Shot blasting", Painting: "Painting", made: "Made, with us", hold: "On hold",
};
const ORDER = Object.keys(CALL_STATION) as CallTo[];
export const byStation = (groups: readonly CallGroup[]): CallGroup[] => [...groups].sort((a, b) => ORDER.indexOf(a.to) - ORDER.indexOf(b.to));

const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
/** Where a group's orders stand, after their count. */
function stand(to: CallTo, n: number): string {
  const one = n === 1;
  if (to === "start") return one ? "is not started" : "are not started";
  if (to === "made") return one ? "is made and waits for Area 2" : "are made and wait for Area 2";
  if (to === "hold") return one ? "is on hold" : "are on hold";
  return `${one ? "waits" : "wait"} for ${CALL_STATION[to].toLowerCase()}`;
}
/** "17 of the 34 late orders wait for cutting": the first group is the page's, the department with the most of them. */
export function callsTitle(groups: readonly CallGroup[]): string {
  const late = groups.reduce((n, g) => n + g.rows.length, 0), first = groups[0];
  if (!first) return "No order is late";
  const n = first.rows.length;
  if (n === late) return late === 1 ? `One order is late, and ${stand(first.to, 1)}` : `All ${formatFigure(late)} late orders ${stand(first.to, late)}`;
  return `${formatFigure(n)} of the ${formatFigure(late)} late orders ${stand(first.to, n)}`;
}

/** An order this many days past its due day comes before the others of its station. */
export const LONG_LATE = 7;
/** The orders shown first where none is long late. */
const FIRST = 8;
/** A station's orders in two: those to ask for first, and the rest behind a press. The rows come the longest late first. */
export function firstOf(g: CallGroup): { first: CallRow[]; rest: CallRow[]; long: boolean } {
  const n = g.rows.filter((r) => (r.daysLate ?? 0) > LONG_LATE).length, long = n > 0, at = long ? n : FIRST;
  return { first: g.rows.slice(0, at), rest: g.rows.slice(at), long };
}
/** What to do about them, over the list. */
export function askTitle(g: CallGroup, n: number, long: boolean): string {
  const these = n === 1 ? "this one" : `these ${formatFigure(n)}`, rest = n < g.rows.length ? " first" : "", late = long ? ", over a week late" : "";
  if (g.to === "start") return `Start ${these}${rest}${late}, or move ${n === 1 ? "its" : "their"} date`;
  if (g.to === "made") return `Ask Area 2 to take ${these}${rest}${late}`;
  if (g.to === "hold") return `Release ${these}${rest}${late}, or move ${n === 1 ? "its" : "their"} date`;
  return `Ask ${CALL_STATION[g.to].toLowerCase()} for ${these}${rest}${late}`;
}

const OF_LINE: Record<ProductLine, string> = { TR: "transformer order", LV: "LV panel order", MB: "meter box order" };
/** What stands behind the press: "9 more, one day late: 7 meter box orders, 2 LV panel orders". */
export function restSays(rows: readonly CallRow[]): string {
  const days = rows.map((r) => r.daysLate ?? 0), most = Math.max(...days), by = new Map<ProductLine, number>();
  for (const r of rows) by.set(r.line, (by.get(r.line) ?? 0) + 1);
  const late = Math.min(...days) === most ? `${some(most, "day")} late` : `up to ${some(most, "day")} late`;
  return `${late}: ${[...by].sort((a, b) => b[1] - a[1]).map(([l, n]) => some(n, OF_LINE[l])).join(", ")}`;
}

/** What to ask for on an order, in one line. */
export const needSays = ({ need }: Pick<CallRow, "need">) => `${need.part ? `${need.part}: ` : ""}${need.does}${need.more ? `, and ${some(need.more, "more component")}` : ""}`;
/** The list as a message to the station: an order a line. */
export function callsMessage(g: CallGroup, rows: readonly CallRow[], day: string): string {
  return [`${CALL_STATION[g.to]}, ${some(rows.length, "late order")}, ${formatDayShort(day)}`, ...rows.map((r) => `${r.bom ? `${r.bom} (${r.mo})` : r.mo}. ${needSays(r)}. ${some(r.daysLate ?? 0, "day")} late`)].join("\n");
}
