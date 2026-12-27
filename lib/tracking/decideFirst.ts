// "Decide first" (R016, R018 to R020, docs/system.md): what of the three lines asks for a decision on the day, the most
// harmful first, each with how much, since when and what holds it. Every figure comes from the page the row opens; the
// four rules of its own stand here once. Pure.
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { HeldAt } from "@/lib/domain/orderBoard";
import { STATION_LABEL, type Station } from "@/lib/domain/stationList";
import type { ProductLine } from "@/lib/domain/lines";

/** The rows in sight before "Show more". */
export const FIRST_ROWS = 7;
/** A machine stood long from this many hours in the last days (R018). */
export const STOOD = { hours: 10, days: 7 } as const;
/** The recorded days a line's pace is the average of (R016). */
export const PACE = 7;

/** An open order as the Orders pages read it; `kind` = its transformer size, panel or box. */
export interface DecideOrder {
  line: ProductLine; mo: string; kind: string; month: string;
  required: number; made: number; left: number; held: HeldAt;
  late: { daysLate: number; reason: string | null } | null;
  /** The day it is expected, when that is after its due day (R015). */
  expected: string | null; due: string | null;
}
/** Components of a late order ready at a station. */
export interface DecideReady { line: ProductLine; mo: string; station: Station; ready: number }
export interface DecidePlan { line: ProductLine; month: string; left: number; /** Working days of the month after the day. */ workDays: number; /** Units the line finished over the recorded days of the pace, any order, and how many days those are. */ pace: { made: number; days: number } | null }
export interface DecidePieces { line: ProductLine; mo: string; part: string; pieces: number }
/** Pieces of a component given to an order that make no whole unit yet, each once, with the stage that has most of them and
 *  the units it has done of its plan. */
export interface DecideWait extends DecidePieces { stage: string; done: number; plan: number }
export interface DecideStop { machine: string; hours: number; why: string }
export interface DecideMachine { machine: string; on: number; pieces: number; sheets: number }

export type DecideKind = "late" | "soon" | "plan" | "nothing" | "waiting" | "stood" | "outside";
export interface Decision {
  kind: DecideKind; tone: "danger" | "warning"; line: ProductLine | null;
  what: string; where: string; /** The one name its page is narrowed to: a machine, a plan month. */ at?: string; much: string; muchMore: string; since: string; sinceMore: string; holds: string;
}

const s = (n: number, one: string, many = `${one}s`) => `${formatFigure(n)} ${n === 1 ? one : many}`;
const sum = <T,>(rows: readonly T[], of: (r: T) => number) => rows.reduce((n, r) => n + of(r), 0);
export const joined = (xs: readonly string[]): string => (xs.length < 2 ? xs[0] ?? "" : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Totals by a key, the largest first. */
export function totals<T>(rows: readonly T[], key: (r: T) => string, of: (r: T) => number): [string, number][] {
  const by = new Map<string, number>();
  for (const r of rows) by.set(key(r), (by.get(key(r)) ?? 0) + of(r));
  return [...by].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en", { numeric: true }));
}
/** The three largest in words, and how many more there are. */
const top = (list: readonly [string, number][], word: (k: string, n: number) => string) =>
  [...list.slice(0, 3).map(([k, n]) => word(k, n)), ...(list.length > 3 ? [`${list.length - 3} more`] : [])].join(", ");

/** What a month plan needs a working day, against what its line made on its last recorded days; null = it finishes, or
 *  nothing is known of the pace (R016). `gap` = how many times the pace; Infinity when nothing was made or no day is left. */
export function planGap(p: DecidePlan): { needs: number | null; made: number; gap: number } | null {
  if (p.left <= 0 || !p.pace?.days) return null;
  const { made } = p.pace, avg = made / p.pace.days;
  if (p.workDays <= 0) return { needs: null, made, gap: Infinity };
  const needs = p.left / p.workDays;
  return needs > avg ? { needs, made, gap: avg > 0 ? needs / avg : Infinity } : null;
}

function lateRow(line: ProductLine, name: string, unit: (kind: string) => string, orders: readonly DecideOrder[], ready: readonly DecideReady[]): Decision[] {
  const late = orders.filter((o) => o.line === line && o.late);
  if (!late.length) return [];
  const oldest = Math.max(...late.map((o) => o.late!.daysLate)), unsaid = late.filter((o) => !o.late!.reason).length;
  const mine = ready.filter((r) => r.line === line && r.ready > 0), at = [...new Set(mine.map((r) => r.station))].map((station) => {
    const rows = mine.filter((r) => r.station === station);
    return { station, orders: new Set(rows.map((r) => r.mo)).size, ready: sum(rows, (r) => r.ready) };
  }).sort((a, b) => b.orders - a.orders || b.ready - a.ready)[0];
  return [{
    kind: "late", tone: "danger", line, what: `${s(late.length, "order")} ${late.length === 1 ? "is" : "are"} late`, where: name,
    much: `${s(sum(late, (o) => o.left), "unit")} left`, muchMore: top(totals(late, (o) => unit(o.kind), () => 1), (k, n) => `${n} of ${k}`),
    since: `Oldest ${s(oldest, "day")}`, sinceMore: unsaid ? `${formatFigure(unsaid)} with no reason yet` : "Each has its reason",
    holds: at ? `${at.station === "Cut" ? "Cutting" : STATION_LABEL[at.station]} holds ${s(at.ready, "component")} of ${at.orders === late.length ? "all of them" : `${formatFigure(at.orders)} of them`}` : "Made, not handed over",
  }];
}

function soonRow(line: ProductLine, name: string, unit: (kind: string) => string, orders: readonly DecideOrder[]): Decision[] {
  const soon = orders.filter((o) => o.line === line && !o.late && o.expected);
  if (!soon.length) return [];
  const dues = [...new Set(soon.flatMap((o) => (o.due ? [o.due] : [])))].sort(), days = [...new Set(soon.map((o) => o.expected!))].sort();
  return [{
    kind: "soon", tone: "warning", line, what: `${s(soon.length, "order")} will be late`, where: name,
    much: `${s(sum(soon, (o) => o.left), "unit")} left`, muchMore: top(totals(soon, (o) => unit(o.kind), () => 1), (k, n) => `${n} of ${k}`),
    since: dues.length === 1 ? `Due ${formatDayShort(dues[0])}` : `Due from ${formatDayShort(dues[0])}`, sinceMore: "",
    holds: `Expected ${days.length < 3 ? joined(days.map((x) => formatDayShort(x))) : `${formatDayShort(days[0])} to ${formatDayShort(days.at(-1)!)}`}`,
  }];
}

function planRow(p: DecidePlan, name: string, unit: (kind: string) => string, orders: readonly DecideOrder[]): { gap: number; row: Decision }[] {
  const g = planGap(p);
  if (!g) return [];
  const per = (n: number) => formatFigure(n >= 100 ? Math.round(n) : Math.round(n * 10) / 10);
  return [{ gap: g.gap, row: {
    kind: "plan", tone: "danger", line: p.line, what: `${p.month.split(" ")[0]}'s plan will not finish`, where: name,
    much: `${s(p.left, "unit")} left`, muchMore: top(totals(orders.filter((o) => o.line === p.line && o.month === p.month), (o) => unit(o.kind), (o) => o.left), (k, n) => `${k} ${formatFigure(n)}`),
    at: p.month, since: g.needs === null ? "No working day left" : `${s(p.workDays, "working day")} left`, sinceMore: "",
    holds: `${g.needs === null ? "" : `Needs ${per(g.needs)} a day. `}The last ${s(p.pace!.days, "recorded day")} finished ${formatFigure(g.made)} in all${p.line === "TR" ? ", those the MTR took with no paper too" : ""}`,
  } }];
}

const lineSums = (rows: readonly DecidePieces[], names: Record<ProductLine, string>) => {
  const lines = totals(rows, (r) => names[r.line], (r) => r.pieces);
  return { where: joined(lines.map(([l]) => l)), muchMore: lines.length > 1 ? lines.map(([l, n]) => `${l} ${formatFigure(Math.round(n))}`).join(", ") : "" };
};
function nothingRow(rows: readonly DecidePieces[], names: Record<ProductLine, string>, day: string): Decision[] {
  const all = sum(rows, (r) => r.pieces), big = [...rows].sort((a, b) => b.pieces - a.pieces)[0];
  return all <= 0 ? [] : [{
    kind: "nothing", tone: "danger", line: null, what: "Pieces stand on nothing", ...lineSums(rows, names), much: s(all, "piece"), since: formatDayShort(day), sinceMore: "",
    holds: `Largest: ${big.mo ? `order ${big.mo}, ` : ""}${big.part || "no part written"}, ${formatFigure(big.pieces)}`,
  }];
}
const DONE_AT: Record<string, string> = { Cutting: "cut", Punching: "cut", Pressing: "pressed", Bending: "bent", Welding: "welded", Painting: "painted" };
function waitingRow(rows: readonly DecideWait[], names: Record<ProductLine, string>): Decision[] {
  const all = Math.round(sum(rows, (r) => r.pieces)), big = [...rows].sort((a, b) => b.pieces - a.pieces)[0];
  return all <= 0 ? [] : [{
    kind: "waiting", tone: "warning", line: null, what: "Pieces wait for a missing part", ...lineSums(rows, names), much: s(all, "piece"), since: "Now", sinceMore: "",
    holds: `Largest: order ${big.mo}, ${big.part.toLowerCase()} ${DONE_AT[big.stage] ?? big.stage.toLowerCase()} ${formatFigure(big.done)} of ${formatFigure(big.plan)}`,
  }];
}

function stoodRow(stops: readonly DecideStop[]): Decision[] {
  const long = totals(stops, (x) => x.machine, (x) => x.hours).filter(([, h]) => h >= STOOD.hours);
  if (!long.length) return [];
  const why = (m: string) => totals(stops.filter((x) => x.machine === m && x.why), (x) => x.why.split(/[;.,(]/)[0].trim().toLowerCase(), (x) => x.hours)[0]?.[0];
  return [{
    kind: "stood", tone: "warning", line: null, what: `${s(long.length, "machine")} stood long`, where: joined(long.slice(0, 3).map(([m]) => m)), ...(long.length === 1 && { at: long[0][0] }),
    much: s(Math.round(sum(long, ([, h]) => h) * 100) / 100, "hour"), muchMore: "", since: `The last ${STOOD.days} days`, sinceMore: "",
    holds: long.slice(0, 3).map(([m, h]) => `${m} ${s(Math.round(h * 100) / 100, "hour")}${why(m) ? ` for ${why(m)}` : ""}`).join("; "),
  }];
}

function outsideRow(machines: readonly DecideMachine[], day: string): Decision[] {
  // units are mixed, so this says "look here": it is no sum (R019)
  const over = machines.filter((m) => m.pieces + m.sheets > m.on).sort((a, b) => b.pieces + b.sheets - a.pieces - a.sheets);
  if (!over.length) return [];
  const [m] = over, out = [m.pieces && s(m.pieces, "piece"), m.sheets && s(m.sheets, "sheet")].filter(Boolean).join(" and ");
  return [{
    kind: "outside", tone: "warning", line: null, what: "More work outside the plan than on it", where: over.slice(0, 6).map((x) => x.machine).join(", "),
    much: s(over.length, "machine"), muchMore: "", since: formatDayShort(day), sinceMore: "", holds: `${m.machine} is the largest: ${out} outside, ${formatFigure(m.on)} on the plan`,
  }];
}

export interface DecideInput {
  day: string; lines: readonly ProductLine[]; names: Record<ProductLine, string>;
  /** A kind as it is said ("1500" of a transformer is "1500 kVA"). */ unit: (line: ProductLine, kind: string) => string;
  orders: readonly DecideOrder[]; ready: readonly DecideReady[]; plans: readonly DecidePlan[];
  nothing: readonly DecidePieces[]; waiting: readonly DecideWait[]; stops: readonly DecideStop[]; machines: readonly DecideMachine[];
}

/** A component of an order and the pieces of it that make no whole unit yet. A piece cut, then bent, is loose at both
 *  stages and is one piece: each part counts once, at the stage that has most of it. Null = none waits. */
export function looseOf(c: Pick<DecideWait, "line" | "mo" | "part"> & { stages: readonly { stage: string; done: number; plan: number; parts: readonly { key: string; done: number; perUnit: number }[] }[] }): DecideWait | null {
  const most = new Map<string, number>(), at = c.stages.map((x) => ({ x, pieces: sum(x.parts, (p) => {
    const loose = Math.max(0, p.done - x.done * p.perUnit);
    most.set(p.key, Math.max(most.get(p.key) ?? 0, loose));
    return loose;
  }) })).sort((a, b) => b.pieces - a.pieces)[0];
  return !at?.pieces ? null : { line: c.line, mo: c.mo, part: c.part, stage: at.x.stage, done: at.x.done, plan: at.x.plan, pieces: Math.round(sum([...most.values()], (n) => n)) };
}

/** The rows of "Decide first" in their order (R020): late, will be late, the plans that will not finish (the widest gap
 *  first), pieces on nothing, pieces waiting, machines that stood, work outside the plan. */
export function decideFirst(x: DecideInput): Decision[] {
  const late = new Set(x.orders.filter((o) => o.late).map((o) => `${o.line}|${o.mo}`)), ready = x.ready.filter((r) => late.has(`${r.line}|${r.mo}`));
  const each = (of: (l: ProductLine, name: string, unit: (k: string) => string) => Decision[]) => x.lines.flatMap((l) => of(l, x.names[l], (k) => x.unit(l, k)));
  return [
    ...each((l, n, u) => lateRow(l, n, u, x.orders, ready)),
    ...each((l, n, u) => soonRow(l, n, u, x.orders)),
    ...x.plans.filter((p) => x.lines.includes(p.line)).flatMap((p) => planRow(p, x.names[p.line], (k) => x.unit(p.line, k), x.orders)).sort((a, b) => (a.gap === b.gap ? 0 : b.gap - a.gap)).map((r) => r.row),
    ...nothingRow(x.nothing.filter((r) => x.lines.includes(r.line)), x.names, x.day),
    ...waitingRow(x.waiting.filter((r) => x.lines.includes(r.line)), x.names),
    ...stoodRow(x.stops),
    ...outsideRow(x.machines, x.day),
  ];
}

/** The open orders of one kind on a line: what is planned, made, left and late, and where most of its units stand. */
export interface KindRow { kind: string; orders: number; planned: number; made: number; left: number; late: number; most: { held: HeldAt; units: number } | null }
export type KindOrder = Pick<DecideOrder, "kind" | "held" | "required" | "made" | "left"> & { late: unknown };
export function kindRows(orders: readonly KindOrder[]): KindRow[] {
  const by = new Map<string, KindOrder[]>();
  for (const o of orders) by.set(o.kind, [...(by.get(o.kind) ?? []), o]);
  return [...by].map(([kind, rows]): KindRow => {
    const at = totals(rows, (o) => o.held, (o) => o.left)[0];
    return { kind, orders: rows.length, planned: sum(rows, (o) => o.required), made: sum(rows, (o) => o.made), left: sum(rows, (o) => o.left), late: rows.filter((o) => o.late).length, most: at ? { held: at[0] as HeldAt, units: at[1] } : null };
  }).sort((a, b) => b.late - a.late || b.left - a.left || a.kind.localeCompare(b.kind, "en", { numeric: true }));
}
