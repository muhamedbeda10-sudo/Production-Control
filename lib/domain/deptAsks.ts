// What was asked of a department (#1345, ADR 0146, R032): units of a component at a station of an order by a day, followed
// by the papers, or a plain sentence closed by hand. How it stands is worked out here each time it is read, off the
// engine's own figure for that order, component and station; nothing of it is kept, so a paper put right moves it. Pure.
import { formatDayShort, formatFigure } from "./format";
import type { BoardRow, OrderBoard } from "./orderBoard";
import { several } from "./orderCalls";
import { FINS, type Station } from "./stationList";
import type { ProductLine } from "./lines";

export const ASK_STATIONS = ["Cut", "Pressing", "Bending", "Welding", "ShotBlast", "Painting", "Delivered"] as const satisfies readonly Station[];
/** The department a station is asked by. */
export const ASK_DEPT: Record<Station, string> = { Cut: "Cutting", Pressing: "Pressing", Bending: "Bending", Welding: "Welding", ShotBlast: "Shot blasting", Painting: "Painting", Delivered: "Area 2" };
export { FINS } from "./stationList";
export const WORDS_MAX = 300;

/** How a request was ended by a person. */
export const ASK_ENDS = ["done", "cancelled", "again"] as const;
export type AskEnd = (typeof ASK_ENDS)[number];

export const ASK_STATES = ["open", "today", "paper", "missed", "past", "done", "cancelled", "again", "gone"] as const;
export type AskState = (typeof ASK_STATES)[number];
/** What still waits for somebody. */
export const ASK_LIVE: ReadonlySet<AskState> = new Set(["open", "today", "paper", "missed", "past", "gone"]);

export interface Standing { done: number; need: number }

/** A component of an order at a station, as the board counts it: null when the order, the component or the step is not
 *  there. An order moved to another month is found by its number when it stands in one month alone. */
export function standingOf(board: Pick<OrderBoard, "rows">, at: { mo: string; month: string; part: string; station: Station }, finsLeft?: (row: BoardRow) => number): Standing | null {
  const row = rowOf(board, at);
  if (!row || row.required <= 0) return null;
  if (at.part === FINS) return finsLeft && at.station === "Welding" ? { need: row.required, done: Math.max(0, row.required - finsLeft(row)) } : null;
  const cell = row.cells[at.part], step = cell?.segments.find((s) => (s.stage === "Punching" ? "Cut" : s.stage) === at.station);
  return cell && step ? { need: cell.need, done: step.done } : null;
}
export function rowOf(board: Pick<OrderBoard, "rows">, at: { mo: string; month: string }): BoardRow | null {
  const mine = board.rows.filter((r) => r.mo.toUpperCase() === at.mo.toUpperCase());
  return mine.find((r) => r.months.includes(at.month)) ?? (mine.length === 1 ? mine[0] : null);
}

/** What can be asked of an order: a component at a station that has units left there. */
export interface AskChoice { part: string; name: string; station: Station; done: number; need: number }
/** Every one of them, in the board's order of components, each along its route. */
export function askChoices(board: OrderBoard, at: { mo: string; month: string }, finsLeft: (row: BoardRow) => number): AskChoice[] {
  const parts = [...board.columns.map((c) => ({ key: c.key, name: c.label })), { key: FINS, name: "Fins" }];
  return parts.flatMap(({ key, name }) => ASK_STATIONS.flatMap((station) => {
    const s = standingOf(board, { ...at, part: key, station }, finsLeft);
    return s && s.need - s.done > 0 ? [{ part: key, name, station, done: Math.floor(s.done), need: s.need }] : [];
  }));
}

export interface AskFacts {
  /** The units asked and what was done when they were; null = a plain sentence. */
  qty: number | null; doneAt: number | null; due: string; ended: AskEnd | null;
  /** Null: the order, the component or the step is no longer in the plan. */
  now: Standing | null;
  today: string;
  /** The last shift of the due day is over. */
  over: boolean;
  /** The papers since it was asked, up to its day, that are not in, in words. */
  papers: readonly string[];
}
export interface AskStands { state: AskState; /** Units that came since it was asked, never over what was asked. */ came: number | null; short: number | null }

/** R032: closed by itself once the station's figure reaches what it was when asked and the units asked, or all the order
 *  needs now; missed only when the day is over, the department's papers since it was asked are in, and it is still short. */
export function standsOf(a: AskFacts): AskStands {
  const none = { came: null, short: null };
  if (a.qty === null || a.doneAt === null) return { ...none, state: a.ended ?? (a.over ? "past" : a.today >= a.due ? "today" : "open") };
  if (!a.now) return { ...none, state: a.ended ?? "gone" };
  const came = Math.min(a.qty, Math.max(0, Math.floor(a.now.done - a.doneAt))), short = a.qty - came, all = { came, short };
  if (a.ended) return { ...all, state: a.ended };
  if (short <= 0 || a.now.done >= a.now.need) return { ...all, state: "done" };
  if (!a.over) return { ...all, state: a.today >= a.due ? "today" : "open" };
  return { ...all, state: a.papers.length ? "paper" : "missed" };
}

/** The first of an order's recorded days whose figure reached what closes the request. */
export function reachedOn(days: readonly { day: string; done: number }[], target: number): string | null {
  return [...days].sort((a, b) => a.day.localeCompare(b.day)).find((d) => d.done >= target)?.day ?? null;
}

/** What was asked, in words: "22 top covers". */
export const askedWords = (a: { qty: number | null; part: string; words: string }) => (a.qty === null ? a.words : `${several(a.qty, a.part.toLowerCase())}${a.words ? `. ${a.words}` : ""}`);

export const ASK_STATE_LABEL: Record<AskState, string> = {
  open: "Open", today: "Due today", paper: "Waits for a paper", missed: "Missed", past: "Past its day", gone: "Not in the plan now", done: "Done", cancelled: "Cancelled", again: "Asked again",
};
/** How it stands, in words. */
export const stateWords = (s: AskStands, due: string): string =>
  s.state === "open" ? `By ${formatDayShort(due)}` : s.state === "missed" ? `Missed, ${formatFigure(s.short ?? 0)} short` : ASK_STATE_LABEL[s.state];

/** What stands beside the state: why it waits, or when it came. */
export function besideWords(s: AskState, x: { due: string; papers: readonly string[]; reached: string | null; reason: string }): string {
  if (s === "paper") return `${x.papers.slice(0, 2).join(", ")}${x.papers.length > 2 ? ` and ${formatFigure(x.papers.length - 2)} more` : ""} not in yet`;
  if (s === "done" && x.reached) return `Paper of ${formatDayShort(x.reached)}${x.reached > x.due ? ", late" : ""}`;
  return x.reason;
}

const RANK: readonly AskState[] = ["missed", "past", "gone", "today", "paper", "open", "done", "again", "cancelled"];
/** Those that wait for somebody first, the worst on top; then by day, the ended ones newest first. */
export const byState = <T extends { state: AskState; due: string; id: number }>(a: T, b: T) =>
  RANK.indexOf(a.state) - RANK.indexOf(b.state) || (ASK_LIVE.has(a.state) ? a.due.localeCompare(b.due) : b.due.localeCompare(a.due)) || b.id - a.id;

/** A request in words to paste in a message. */
export function askMessage(a: { to: string; line: ProductLine; mo: string; bom: string; what: string; due: string; units: boolean; done: number | null; need: number | null }): string {
  const order = [a.bom && `BoM ${a.bom}`, a.mo && `Order ${a.mo}`].filter(Boolean).join("\n"); // the BoM first: it is what the floor and the owner look for
  return [a.to && `${a.to}, please`, order, a.units ? `Needed: ${a.what}` : a.what, `By the end of ${formatDayShort(a.due)}`, a.units && a.done !== null && a.need !== null ? `Done so far: ${formatFigure(a.done)} of ${formatFigure(a.need)}` : ""].filter(Boolean).join("\n");
}
