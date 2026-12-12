// The Day layout (#504, ADR 0058) of the planner's Manual plan
// session (D190) as the assistant changes it in a chat. The person's words
// become a few edits; this module applies them to a layout the same way every
// time. It judges nothing: the engine's check (the session's check on the
// planner) is the only judge of a layout's rules and numbers.

import { PLAN_ASSY } from "@/lib/domain/plannerAdvice";

export type Assy = (typeof PLAN_ASSY)[number];
/** One Order line's units on one day (the engine's layout row). */
export type LayoutRow = { model: string; so: string; mo: string } & Record<Assy, number>;
/** A Day layout: ISO date → its rows, in the person's order inside the day. */
export type Layout = Record<string, LayoutRow[]>;
/** An Order line of the session (open units per assembly). */
export interface OrderLine { model: string; so: string; mo: string; backlog?: boolean; units?: Partial<Record<Assy, number>>; due_first?: string | null; due_last?: string | null }

/** Which Order line an edit means: the model, with SO / MO when the model has more than one line. */
export interface OrderLineRef { model: string; so?: string; mo?: string }

export type LayoutEdit =
  /** Units of a line from one day to another: `units` of each assembly it has that day (all of them when not given). */
  | { op: "move"; line: OrderLineRef; from: string; to: string; units?: number; assy?: Assy }
  /** A line's exact units on a day (0 takes it off the day). */
  | { op: "set"; line: OrderLineRef; day: string; units: Partial<Record<Assy, number>> }
  /** Every row of a day onto another day (a day freed). */
  | { op: "move_day"; from: string; to: string }
  /** A line to the top of its day. */
  | { op: "first"; line: OrderLineRef; day: string };

export const LAYOUT_EDIT_OPS = ["move", "set", "move_day", "first"] as const;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const key = (r: { model: string; so: string; mo: string }) => `${r.model}\u0000${r.so}\u0000${r.mo}`;
const lineName = (r: { model: string; so: string; mo: string }) => `${r.model} SO ${r.so || "-"} MO ${r.mo || "-"}`;
const emptyRow = (l: { model: string; so: string; mo: string }): LayoutRow => ({ model: l.model, so: l.so, mo: l.mo, CF: 0, TC: 0, TN: 0, CB: 0 });
const rowUnits = (r: LayoutRow) => PLAN_ASSY.reduce((s, a) => s + (r[a] || 0), 0);

/** A deep copy of a layout with every row's assemblies as whole numbers (missing = 0). */
export function copyLayout(l: Layout | null | undefined): Layout {
  const out: Layout = {};
  for (const [d, rows] of Object.entries(l ?? {})) out[d] = rows.map((r) => ({ ...emptyRow(r), ...Object.fromEntries(PLAN_ASSY.map((a) => [a, Number(r[a]) || 0])) }));
  return out;
}

/** The one line `ref` names, among the session's lines and the layout's rows, or what is wrong in words. */
export function findLine(ref: OrderLineRef, lines: readonly OrderLine[], layout: Layout): { model: string; so: string; mo: string } | string {
  const all = new Map<string, { model: string; so: string; mo: string }>();
  for (const l of lines) all.set(key(l), { model: l.model, so: l.so, mo: l.mo });
  for (const rows of Object.values(layout)) for (const r of rows) if (!all.has(key(r))) all.set(key(r), { model: r.model, so: r.so, mo: r.mo });
  const same = (a: string | undefined, b: string) => a === undefined || a.trim().toLowerCase() === b.toLowerCase();
  const hits = [...all.values()].filter((l) => same(ref.model, l.model) && same(ref.so, l.so) && same(ref.mo, l.mo));
  if (hits.length === 1) return hits[0];
  const asked = `${ref.model}${ref.so ? ` SO ${ref.so}` : ""}${ref.mo ? ` MO ${ref.mo}` : ""}`;
  if (!hits.length) return `No order line ${asked} in this plan's demand.`;
  return `${asked} has ${hits.length} order lines — name the SO or MO: ${hits.slice(0, 8).map(lineName).join("; ")}.`;
}

function dayOk(d: string, days: ReadonlySet<string>): string | null {
  if (!ISO.test(d)) return `${d} is not a date (YYYY-MM-DD).`;
  return days.has(d) ? null : `${d} is not a day of this plan (its days: ${[...days].join(", ")}).`;
}

/** The row of a line on a day, made when missing (at the end of the day). */
function rowOn(l: Layout, day: string, line: { model: string; so: string; mo: string }): LayoutRow {
  const rows = (l[day] ??= []);
  let r = rows.find((x) => key(x) === key(line));
  if (!r) rows.push((r = emptyRow(line)));
  return r;
}

/** Rows with no units leave their day, and days with no rows leave the layout. */
export function tidyLayout(l: Layout): Layout {
  const out: Layout = {};
  for (const d of Object.keys(l).sort()) {
    const rows = l[d].filter((r) => rowUnits(r) > 0);
    if (rows.length) out[d] = rows;
  }
  return out;
}

function apply(l: Layout, e: LayoutEdit, lines: readonly OrderLine[], days: ReadonlySet<string>): string | null {
  if (e.op === "move_day") {
    const bad = dayOk(e.from, days) ?? dayOk(e.to, days);
    if (bad) return bad;
    if (e.from === e.to) return null;
    for (const r of l[e.from] ?? []) {
      const t = rowOn(l, e.to, r);
      for (const a of PLAN_ASSY) t[a] += r[a];
    }
    delete l[e.from];
    return null;
  }
  const line = findLine(e.line, lines, l);
  if (typeof line === "string") return line;
  const name = lineName(line);
  if (e.op === "set") {
    const bad = dayOk(e.day, days);
    if (bad) return bad;
    const r = rowOn(l, e.day, line);
    for (const [a, n] of Object.entries(e.units) as [Assy, number][]) {
      if (!Number.isInteger(n) || n < 0) return `${name} ${a} on ${e.day}: units must be a whole number ≥ 0.`;
      r[a] = n;
    }
    return null;
  }
  if (e.op === "first") {
    const bad = dayOk(e.day, days);
    if (bad) return bad;
    const rows = l[e.day] ?? [];
    const i = rows.findIndex((x) => key(x) === key(line));
    if (i < 0) return `${name} has no units on ${e.day}.`;
    rows.unshift(...rows.splice(i, 1));
    return null;
  }
  const bad = dayOk(e.from, days) ?? dayOk(e.to, days);
  if (bad) return bad;
  const from = (l[e.from] ?? []).find((x) => key(x) === key(line));
  const assys = PLAN_ASSY.filter((a) => (e.assy ? a === e.assy : (from?.[a] ?? 0) > 0));
  if (!from || !assys.some((a) => from[a] > 0)) return `${name} has no ${e.assy ?? "units"} on ${e.from}.`;
  if (e.units !== undefined) {
    if (!Number.isInteger(e.units) || e.units < 1) return "units to move must be a whole number ≥ 1.";
    const short = assys.filter((a) => from[a] < e.units!);
    if (short.length) return `${name} has only ${short.map((a) => `${from[a]} ${a}`).join(", ")} on ${e.from}, not ${e.units}.`;
  }
  if (e.from === e.to) return null;
  const to = rowOn(l, e.to, line);
  for (const a of assys) {
    const n = e.units ?? from[a];
    from[a] -= n;
    to[a] += n;
  }
  return null;
}

/** The edits applied in order to a copy of `base`, or the first that cannot apply (nothing applied then). */
export function applyLayoutEdits(base: Layout, edits: readonly LayoutEdit[], lines: readonly OrderLine[], days: readonly string[]): { layout: Layout } | { error: string } {
  const l = copyLayout(base);
  const open = new Set(days);
  for (const [i, e] of edits.entries()) {
    const err = apply(l, e, lines, open);
    if (err) return { error: edits.length > 1 ? `Edit ${i + 1} (${e.op}): ${err}` : err };
  }
  return { layout: tidyLayout(l) };
}

/** One day of a layout as the assistant shows it: its rows in order, with each line's units. */
export function layoutDay(l: Layout, day: string) {
  const rows = l[day] ?? [];
  return { date: day, rows: rows.map((r) => ({ model: r.model, so: r.so, mo: r.mo, ...Object.fromEntries(PLAN_ASSY.filter((a) => r[a]).map((a) => [a, r[a]])) })), units: Object.fromEntries(PLAN_ASSY.map((a) => [a, rows.reduce((s, r) => s + r[a], 0)])) };
}

/** A layout's units per day and assembly (what each day holds, in short). */
export function layoutDays(l: Layout) {
  return Object.keys(l).sort().map((d) => ({ date: d, lines: l[d].length, ...layoutDay(l, d).units }));
}

/** A short fingerprint of a layout: the same layout, the same text (a card is made on it). */
export function layoutKey(l: Layout): string {
  return JSON.stringify(Object.keys(l).sort().map((d) => [d, l[d].map((r) => [r.model, r.so, r.mo, ...PLAN_ASSY.map((a) => r[a] || 0)])]));
}
