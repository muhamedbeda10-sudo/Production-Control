// The Orders page (#1324, ADR 0141): the late orders of the three lines by the department to call, then the others in
// their own groups, an order a row in one group only. The rows are the list's (lib/domain/orderList.ts, the engine's
// stages and the one late list), what holds each is the station it is held at and the parts its next unit lacks there
// (the engine's Parts window). No figure of its own. Pure.
import { formatDayShort, formatFigure } from "./format";
import { LINE_NAME, type ProductLine } from "./lines";
import { HELD_LABEL, HELD_ORDER, WHOLE_KEY, type BoardCell, type BoardColumn, type HeldAt } from "./orderBoard";
import { endSays, type OrderEnd } from "./orderEnd";
import { partsShort, rowKeyOf, type OrderRow } from "./orderList";
import { atStations } from "./stationList";
import type { OrderParts } from "@/lib/tracking/engine";

/** Who a late order asks for: a station's department, the one who plans it (nothing cut yet), Area 2, or whoever holds it. */
export type CallTo = "start" | "Cut" | "Pressing" | "Bending" | "Welding" | "ShotBlast" | "Painting" | "made" | "hold";
export const CALL_TITLE: Record<CallTo, string> = {
  Cut: "Ask cutting", Pressing: "Ask pressing", Bending: "Ask bending", Welding: "Ask welding", ShotBlast: "Ask shot blasting", Painting: "Ask painting",
  start: "Start or move its date", made: "Made, ask Area 2 to take them", hold: "On hold, release or move its date",
};
/** The groups with no department's work to ask for stand after those with it. */
const LAST: readonly CallTo[] = ["made", "start", "hold"];

const nothingDone = (cells: Record<string, BoardCell>) => Object.values(cells).every((c) => c.segments.every((s) => s.done === 0));
export function callOf(r: Pick<OrderRow, "held" | "cells">): CallTo {
  if (r.held === "hold" || r.held === "made") return r.held;
  if (r.held === "idle" || r.held === "closed" || (r.held === "Cut" && nothingDone(r.cells))) return "start";
  return r.held;
}

/** What a stage's units are, before the next one takes them. */
const DONE_WORD: Record<string, string> = { Cut: "cut", Punching: "cut", Pressing: "pressed", Bending: "bent", Welding: "welded", ShotBlast: "blasted", Painting: "painted" };
const TO_DO: Partial<Record<HeldAt, string>> = { Cut: "cut", Pressing: "press", Bending: "bend", Welding: "weld", ShotBlast: "blast", Painting: "paint" };
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
/** A count of a component, its name in small letters: "22 top covers", "1 tank". */
export const several = (n: number, name: string) => `${formatFigure(n)} ${n === 1 || /(s|assy)$/.test(name) ? name : /(x|ch|sh)$/.test(name) ? `${name}es` : `${name}s`}`;
/** The parts named before the others are only counted. */
const NAMED = 2;

/** One component's lack at cutting: the parts its next unit waits for with what is cut of what is needed, else how many
 *  units are still to cut. */
function lackOf(label: string, left: number, parts: Pick<OrderParts, "components"> | undefined): { name: string; words: string; also: string } {
  const name = label.toLowerCase(), short = partsShort("Cut", label, parts);
  if (!short) return { name, words: `${formatFigure(left)} to cut`, also: `${several(left, name)} to cut` };
  const nameOf = (p: (typeof short)[number]) => (p.no === null ? p.name : String(p.no)), at = (p: (typeof short)[number]) => `${nameOf(p)} (${formatFigure(Math.floor(p.done))} of ${formatFigure(p.needed)})`;
  const more = short.length - NAMED, word = short.length === 1 ? "part" : "parts";
  const said = `${word} ${list([...short.slice(0, NAMED).map(at), ...(more > 0 ? [`${formatFigure(more)} more`] : [])])}`;
  return { name, words: `missing ${said}`, also: `${name} ${said}` };
}

/** The components of an order that wait at a station: the one that holds it first, then the most units first. */
const waitsAt = (r: Pick<OrderRow, "cells">, to: CallTo, columns: readonly BoardColumn[]) => columns.flatMap((c) => {
  const cell = r.cells[c.key], at = cell && atStations(cell).find((s) => s.station === to && s.ready > 0);
  if (!at) return [];
  const i = cell.segments.findIndex((s) => (s.stage === "Punching" ? "Cut" : s.stage) === to);
  return [{ label: c.label, units: at.ready, first: !!cell.holds, before: DONE_WORD[cell.segments[i - 1]?.stage] ?? "" }];
}).sort((a, b) => Number(b.first) - Number(a.first) || b.units - a.units);

/** What to ask for on an order (#1463): one component and what to do with it, in the words said on the phone; the other
 *  components that wait at the same station are counted. */
export interface CallNeed { /** "" when the order waits at no station. */ part: string; does: string; more: number }
export function needOf(r: Pick<OrderRow, "held" | "cells" | "after" | "facts" | "heldPart" | "left">, columns: readonly BoardColumn[], parts?: Pick<OrderParts, "components">): CallNeed {
  const to = callOf(r), [first, ...others] = to === "start" || to === "hold" || to === "made" ? [] : waitsAt(r, to, columns);
  if (!first) return { part: "", does: holdsWords(r, columns, parts), more: 0 };
  const short = to === "Cut" ? partsShort("Cut", first.label, parts) : null, verb = TO_DO[to as HeldAt];
  if (!short) return { part: first.label, does: `${verb} ${formatFigure(first.units)}`, more: others.length };
  const at = short.slice(0, NAMED).map((p) => `${p.no === null ? p.name : p.no}${p.done >= 1 ? ` (${formatFigure(Math.floor(p.done))} of ${formatFigure(p.needed)} cut)` : ""}`), left = short.length - NAMED;
  return { part: first.label, does: `cut ${short.length === 1 ? "part" : "parts"} ${list([...at, ...(left > 0 ? [`${formatFigure(left)} more`] : [])])}`, more: others.length };
}

/** What holds an order, in one line: the components waiting at the station it is held at. */
export function holdsWords(r: Pick<OrderRow, "held" | "heldPart" | "cells" | "after" | "facts" | "left">, columns: readonly BoardColumn[], parts?: Pick<OrderParts, "components">): string {
  const to = callOf(r);
  if (to === "start") return nothingDone(r.cells) ? "Nothing cut yet" : "Waits at no station: open it";
  if (to === "hold") return r.facts.find((f) => f.label === "Hold")?.value ?? "On hold";
  if (to === "made") return r.after ? `${formatFigure(r.after.units)} made, not delivered` : "All made";
  const waits = waitsAt(r, to, columns);
  if (!waits.length) return `Waits for ${HELD_LABEL[to].toLowerCase()}`;
  if (to === "Cut") {
    const [first, ...others] = waits.map((w) => ({ ...w, ...lackOf(w.label, w.units, parts) })), more = others.length - NAMED;
    return `${first.label}: ${first.words}${others.length ? `. Also ${[...others.slice(0, NAMED).map((o) => o.also), ...(more > 0 ? [`${formatFigure(more)} more`] : [])].join(", ")}` : ""}`;
  }
  // components that come from different stations are said apart
  return [...new Set(waits.map((w) => w.before))].map((before) => `${list(waits.filter((w) => w.before === before).map((w) => several(w.units, w.label.toLowerCase())))}${before ? `, ${before} and waiting` : ` to ${TO_DO[to]}`}`).join("; ");
}

/** One component's small bar in the list. */
export interface OrderBar { name: string; short: string; done: number; /** False = the order does not have it. */ applies: boolean }
const letters = (name: string) => { const w = name.replace(/ assy$/, "").split(" "); return (w.length > 1 ? w[0][0] + w[1][0] : name.slice(0, 2)).toUpperCase(); };
/** Whole units of the order that have a component ready: a unit bought outside is, and three hinge covers are one box's. */
const unitsReady = (x: BoardCell, ordered: number) => { const all = x.need + x.outside; return all > 0 ? Math.floor(((x.done + x.outside) * ordered) / all + 1e-6) : 0; };
/** An order's components, a bar each, finished here of the units ordered. None for an order whose plan names no components: its one figure is what is left of it. */
export function barsOf(r: Pick<OrderRow, "cells" | "required">, line: ProductLine, columns: readonly BoardColumn[]): { bars: OrderBar[]; holdsBar: string | null } {
  if (r.cells[WHOLE_KEY] || !Object.keys(r.cells).length) return { bars: [], holdsBar: null };
  const parts = columns.filter((c) => c.key !== WHOLE_KEY);
  return {
    bars: parts.map((c) => { const x = r.cells[c.key]; return { name: x && x.need <= 0 && x.outside > 0 ? `${c.label}, bought outside` : c.label, short: line === "TR" ? c.key : letters(c.label), done: x ? unitsReady(x, r.required) : 0, applies: !!x }; }),
    holdsBar: parts.find((c) => r.cells[c.key]?.holds)?.label ?? null,
  };
}

export interface CallRow {
  key: string; mo: string; moKey: string | null; bom: string; soi: string; customer: string; line: ProductLine; type: string; months: string[];
  left: number; required: number; due: string | null; daysLate: number | null;
  /** The day it is expected, null when not known or not read yet, and its words. */
  expected: string | null; expectedSays: string;
  held: HeldAt; holds: string; need: CallNeed; bars: OrderBar[]; /** The component that holds it, by its bar's name. */ holdsBar: string | null; reason: string | null; words: string; recovery: string; urgent: boolean; noMap: boolean;
  group: "late" | "soon" | "rest";
}
export const typeOf = (line: ProductLine, kva: string) => (!kva ? "Not written" : line === "TR" && /^\d/.test(kva) ? `${kva} kVA` : kva);

/** An order of a line as the page shows it. `finish` = its one expected finish (R035), undefined while it is being read. */
export function callRow(r: OrderRow, x: { line: ProductLine; columns: readonly BoardColumn[]; parts?: Pick<OrderParts, "components">; finish?: OrderEnd | null }): CallRow {
  const group = r.late ? "late" : r.expected ? "soon" : "rest";
  const f = x.finish;
  return {
    key: `${x.line}|${rowKeyOf(r)}`, mo: r.mo, moKey: r.late?.moKey ?? null, bom: r.bom, soi: r.soi, customer: r.customer, line: x.line, type: typeOf(x.line, r.kva), months: r.months,
    left: r.left, required: r.required, due: r.due, daysLate: r.late?.daysLate ?? null, expected: f?.day ?? null, expectedSays: f === undefined ? "" : endSays(f),
    held: r.held, holds: holdsWords(r, x.columns, x.parts), need: needOf(r, x.columns, x.parts), ...barsOf(r, x.line, x.columns), reason: r.late?.reason ?? null, words: r.late?.words ?? "", recovery: r.recovery, urgent: r.urgent || r.priority, noMap: r.noMap, group,
  };
}

export interface CallGroup { to: CallTo; title: string; rows: CallRow[]; units: number }
export interface Calls { late: CallGroup[]; soon: CallRow[]; rest: CallRow[] }
/** The rows in the page's groups: the late by who to call, the department with the most late orders first; what will be
 *  late, the most units left first, so that an order short of its last pieces does not stand above one not begun; the rest by the step they wait at. */
export function callsOf(rows: readonly (CallRow & { to: CallTo })[]): Calls {
  const by = new Map<CallTo, CallRow[]>();
  for (const r of rows) if (r.group === "late") by.set(r.to, [...(by.get(r.to) ?? []), r]);
  const late = [...by].map(([to, mine]): CallGroup => ({ to, title: CALL_TITLE[to], units: mine.reduce((n, r) => n + r.left, 0), rows: mine.sort((a, b) => (b.daysLate ?? 0) - (a.daysLate ?? 0) || a.mo.localeCompare(b.mo)) }))
    .sort((a, b) => LAST.indexOf(a.to) - LAST.indexOf(b.to) || b.rows.length - a.rows.length || HELD_ORDER.indexOf(a.to as HeldAt) - HELD_ORDER.indexOf(b.to as HeldAt));
  const soonest = (a: CallRow, b: CallRow) => (a.due ?? "9").localeCompare(b.due ?? "9") || a.mo.localeCompare(b.mo);
  return {
    late, soon: rows.filter((r) => r.group === "soon").sort((a, b) => b.left - a.left || soonest(a, b)),
    rest: rows.filter((r) => r.group === "rest").sort((a, b) => HELD_ORDER.indexOf(a.held) - HELD_ORDER.indexOf(b.held) || soonest(a, b)),
  };
}

export interface CallType { value: string; label: string; line: ProductLine; count: number }
/** The types the open orders have, line by line, each with its orders. */
export function callTypes(rows: readonly Pick<CallRow, "line" | "type">[], lines: readonly ProductLine[]): CallType[] {
  return lines.flatMap((line) => {
    const n = new Map<string, number>();
    for (const r of rows) if (r.line === line) n.set(r.type, (n.get(r.type) ?? 0) + 1);
    return [...n].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([type, count]) => ({ value: `${line}|${type}`, line, count, label: `${lines.length > 1 && line !== "TR" ? `${LINE_NAME[line]}: ` : ""}${type}` }));
  });
}

/** The panels and the meter boxes in one line: they share a due day, so what matters is whether their plan finishes. */
export function boxesSays(rows: readonly Pick<CallRow, "line" | "due" | "group">[], plans: readonly { line: ProductLine; finishes: boolean | null }[]): string | null {
  const lines = plans.filter((p) => rows.some((r) => r.line === p.line));
  const open = rows.filter((r) => lines.some((p) => p.line === r.line));
  if (!open.length) return null;
  const late = open.filter((r) => r.group === "late").length, dues = [...new Set(open.map((r) => r.due))];
  const due = late ? `${formatFigure(late)} of ${formatFigure(open.length)} ${late === 1 ? "is" : "are"} past ${late === 1 ? "its" : "their"} due day` : `None is past its due day${dues.length === 1 && dues[0] ? `, all are due on ${formatDayShort(dues[0])}` : ""}`;
  const wont = lines.filter((p) => p.finishes === false), will = lines.filter((p) => p.finishes === true);
  // once every one of them is past its day, whether the month would finish answers nothing
  const plan = late === open.length ? "" : !wont.length ? (will.length === lines.length ? (lines.length > 1 ? "Both plans finish at this pace" : "The plan finishes at this pace") : "") : wont.length === lines.length ? (lines.length > 1 ? "Neither plan will finish at this pace" : "The plan will not finish at this pace") : `The plan of the ${LINE_NAME[wont[0].line]} will not finish at this pace`;
  return `${due}.${plan ? ` ${plan}.` : ""}`;
}
