// One question to one set (ADR 0142): which rows, how they are put together and in which order. The report runner counts
// (lib/domain/reports/run.ts), never the model, and what must not be added up is refused with the reason.

import { formatValue, isEmpty, type Ctx, type Row } from "@/lib/domain/reports/template";
import { formatsOf, labelOf, runQuery } from "@/lib/domain/reports/run";
import { sourceOf } from "@/lib/domain/reports/sources";
import type { Condition, ConditionOp, Format, Measure, Query } from "@/lib/domain/reports/spec";
import { askSet, columnOfSet, HIDDEN, type AskSet } from "./sets";
import { bareSymbol, type Ledger } from "./ledger";
import type { Names } from "./names";

/** The question is wrong: the words are for the model. */
export class Refused extends Error {}

export const ASK_OPS = { is: "in", is_not: "notIn", contains: "contains", more_than: "gt", at_least: "gte", less_than: "lt", at_most: "lte", empty: "empty", not_empty: "notEmpty" } as const satisfies Record<string, ConditionOp>;
export type AskOp = keyof typeof ASK_OPS;
export const ASK_HOWS = ["count", "different", "sum", "average", "smallest", "largest"] as const;
export type AskHow = (typeof ASK_HOWS)[number];
export interface AskIn {
  set: string; day?: string; from?: string; to?: string; shift?: string; month?: string;
  where?: { column: string; op: AskOp; values?: string[] }[];
  by?: string[]; measures?: { how: AskHow; column?: string }[]; show?: string[]; sort?: string; down?: boolean; limit?: number;
}

export const ROWS_MOST = 40;
const SHOWN = 8, CHOICES = 30;
const NUMBERS: ReadonlySet<Format> = new Set(["int", "num", "pct", "hours", "sign"]);

const same = (v: unknown) => String(v ?? "").trim().toLowerCase();

function columnOf(set: AskSet, id: string) {
  const c = columnOfSet(set, id);
  if (!c) throw new Refused(`"${set.id}" has no column "${id}". It has: ${set.show.join(", ")}.`);
  return c;
}

/** The runner's query for a question, checked against the set. */
export function queryOf(i: AskIn, ledger: Ledger): { set: AskSet; query: Query; ids: string[] } {
  const set = askSet(i.set);
  if (!set) throw new Refused(`There is no set "${i.set}".`);
  const where = (i.where ?? []).map((w): Condition => {
    const c = columnOf(set, w.column), op = ASK_OPS[w.op];
    if (!op) throw new Refused(`"${w.op}" is no way to compare.`);
    if (op === "empty" || op === "notEmpty") return { field: w.column, op };
    // a symbol stands for its real name, or for the figure it was given with
    const values = (w.values ?? []).map((v) => {
      const s = String(v), name = ledger.nameOf(s), fig = name ? null : ledger.figureOf(s);
      return name ? name.label : fig ? (fig.v as string | number) : v;
    });
    if (!values.length) throw new Refused(`Say what "${w.column}" is compared with.`);
    if (op === "in" || op === "notIn") return { field: w.column, op, value: values };
    if (op === "contains") return { field: w.column, op, value: String(values[0]) };
    const one = values[0];
    if (c.format === "day") { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(one))) throw new Refused(`"${w.column}" is a day: write it as year-month-day.`); }
    else if (!NUMBERS.has(c.format) || !Number.isFinite(Number(one))) throw new Refused(`"${w.column}" cannot be compared with "${w.values?.[0]}".`);
    return { field: w.column, op, value: c.format === "day" ? String(one) : Number(one) };
  });
  const by = i.by ?? [];
  by.forEach((x) => columnOf(set, x));
  const measures = (i.measures ?? []).map((m, n): Measure => {
    if (m.how === "count") return { id: `m${n + 1}`, agg: "count", label: "Rows" };
    if (!m.column) throw new Refused(`Say which column "${m.how}" is of.`);
    const c = columnOf(set, m.column);
    if (m.how === "different") return { id: `m${n + 1}`, agg: "distinct", field: m.column, label: `${c.label} (different)` };
    if ((m.how === "sum" || m.how === "average") && !set.adds.includes(m.column)) throw new Refused(`"${m.column}" of "${set.id}" is never added up or averaged. Those that may: ${set.adds.join(", ") || "none"}.`);
    if (!NUMBERS.has(c.format) && c.format !== "day") throw new Refused(`"${m.column}" is no figure.`);
    return { id: `m${n + 1}`, agg: m.how === "sum" ? "sum" : m.how === "average" ? "avg" : m.how === "smallest" ? "min" : "max", field: m.column, label: `${c.label} (${m.how})`, ...(m.how === "average" ? { format: "num" as const } : {}) };
  });
  if (by.length && !measures.length) measures.push({ id: "m1", agg: "count", label: "Rows" });
  const sums = measures.some((m) => m.agg === "sum" || m.agg === "avg");
  const open = sums ? set.needs.filter((x) => !by.includes(x) && !where.some((w) => w.field === x && w.op === "in" && (w.value as unknown[]).length === 1)) : [];
  if (open.length) throw new Refused(`In "${set.id}" the same unit stands in several rows. Filter ${open.map((x) => `"${x}"`).join(" and ")} to one value, or put ${open.length > 1 ? "them" : "it"} in "by".`);
  const ids = measures.length ? [...by, ...measures.map((m) => m.id)] : i.show?.length ? i.show : set.show.slice(0, SHOWN);
  if (!measures.length) ids.forEach((x) => columnOf(set, x));
  // a measure is sorted by its own name (m1) or by its column's
  const sortBy = !i.sort ? null : ids.includes(i.sort) || (!measures.length && set.show.includes(i.sort)) ? i.sort : measures.find((m) => m.field === i.sort || (i.sort === "count" && m.agg === "count"))?.id;
  if (sortBy === undefined) throw new Refused(`It cannot be sorted by "${i.sort}". What comes back: ${ids.join(", ")}.`);
  return { set, ids, query: { source: set.id, where, ...(measures.length ? { groupBy: by, measures } : {}), ...(sortBy ? { sort: [{ by: sortBy, desc: i.down ?? true }] } : {}) } };
}

/** The smallest and the largest day of rows: the runner compares numbers alone. */
function dayEnds(rows: readonly Row[], q: Query, out: Row[]): void {
  const src = sourceOf(q.source)!;
  for (const m of q.measures ?? []) {
    if ((m.agg !== "min" && m.agg !== "max") || src.columns.find((c) => c.id === m.field)?.format !== "day") continue;
    for (const r of out) {
      const days = rows.filter((x) => (q.groupBy ?? []).every((g) => String(x[g] ?? "") === String(r[g] ?? ""))).map((x) => String(x[m.field!] ?? "")).filter(Boolean).sort();
      r[m.id] = (m.agg === "min" ? days[0] : days[days.length - 1]) ?? null;
    }
  }
}

/** The report's own words for a paper that names no machine are no machine's name. */
const noMachine = (r: Row): Row => (r.machine === "(no machine)" ? { ...r, machine: null } : r);

/** The condition compared as people write it: a text whatever its letters, a day as a day. */
function evened(rows: readonly Row[], where: readonly Condition[], none: AskSet["none"] = {}): { rows: Row[]; where: Condition[] } {
  const dayCut = where.filter((w) => (w.op === "gt" || w.op === "gte" || w.op === "lt" || w.op === "lte") && typeof w.value === "string");
  const words = where.filter((w) => w.op === "in" || w.op === "notIn");
  return {
    where: where.filter((w) => !dayCut.includes(w) && !words.includes(w)),
    rows: rows.map(noMachine).filter((r) => dayCut.every((w) => {
      const v = String(r[w.field] ?? ""), x = String(w.value);
      return !!v && (w.op === "gt" ? v > x : w.op === "gte" ? v >= x : w.op === "lt" ? v < x : v <= x);
    }) && words.every((w) => {
      // a model is met by its own name and by the ERP's item code of it
      const has = [isEmpty(r[w.field]) ? none[w.field] ?? "" : r[w.field], ...(w.field === "bom" ? [r.fg, r.fgBom].filter((x) => !isEmpty(x)) : [])].map(same);
      return (w.value as unknown[]).some((x) => has.includes(same(x))) === (w.op === "in");
    })),
  };
}

/** What was read: the set's title, the days it was read of (none: now) and what else narrows it, and where it opens. */
export interface ReadOf { title: string; days: readonly string[]; also: string; href: string | null }
const whenWords = (r: ReadOf): string => [r.days.length ? r.days.map((d) => formatValue(d, "day")).join(" to ") : "now", r.also].filter(Boolean).join(", ");

/** The rows of a question, counted and in their order. */
function foundOf(i: AskIn, rows: readonly Row[], ledger: Ledger) {
  const { set, ids, query } = queryOf(i, ledger), { rows: even, where } = evened(rows, query.where ?? [], set.none);
  // every condition is applied here, so that what is counted beside the groups is counted over their own rows
  const kept = runQuery(even, { source: query.source, where }, {} as Ctx);
  const found = runQuery(kept, { ...query, where: undefined, limit: undefined, sort: undefined }, {} as Ctx);
  dayEnds(kept, query, found);
  return { set, ids, query, kept, found, sorted: query.sort ? runQuery(found, { source: query.source, sort: query.sort }, {} as Ctx) : found };
}

/** The same rows with their real values, for a file: they never go to the model. */
export function rowsOf(i: AskIn, rows: readonly Row[], ledger: Ledger, most: number): { columns: { id: string; label: string; format: Format }[]; rows: Row[] } {
  const { ids, query, kept, sorted } = foundOf(i, rows, ledger), formats = formatsOf(query);
  return { columns: ids.map((id) => ({ id, label: labelOf(query, id), format: formats[id] ?? "text" })), rows: query.measures?.length && !kept.length ? [] : sorted.slice(0, Math.min(i.limit ?? most, most)) };
}

/** What comes back of a question, each cell a symbol with its value, a hidden name's symbol, or a word. */
export function answerOf(i: AskIn, rows: readonly Row[], ledger: Ledger, names: Names, read: ReadOf, most = ROWS_MOST): string {
  const { set, ids, query, kept, found, sorted } = foundOf(i, rows, ledger);
  if (!found.length || (query.measures?.length && !kept.length)) {
    return `No row fits: ${read.title}, ${whenWords(read)}.${noneOf(i, rows, ledger, names)}`;
  }
  // what goes out keeps the symbol the model sent: a name of old plans would not be known again
  const formats = formatsOf(query), said = whereWords(i, ledger, true), sent = whereWords(i, ledger, false);
  const from = ledger.read({ title: read.title, said: [whenWords(read), said].filter(Boolean).join(", "), href: read.href });
  const cut = sorted.slice(0, Math.min(Math.max(1, i.limit ?? most), most));
  const lines = cut.map((r) => ids.map((id) => cellOf(r[id], id, formats[id] ?? "text", labelOf(query, id), ledger, names, from, set.none?.[id])).join(" | "));
  // a total is no row to be counted
  const all = query.measures?.length && !query.groupBy?.length ? "In all" : `${ledger.figure(found.length, "int", "rows", from)} rows${cut.length < found.length ? `, the first ${cut.length} of them here; count or add with measures, never by hand` : ""}`;
  const when = [read.days.length ? read.days.map((d) => ledger.figure(d, "day", "the day read", from)).join(" to ") : "now", read.also].filter(Boolean).join(", ");
  return `${read.title}, ${when}${said ? `, ${ledger.text(names.hidden(sent, ledger, true), "filter", undefined, said)}` : ""}. ${all}.\n${ids.map((id) => (id === labelOf(query, id) ? id : `${id} ${labelOf(query, id)}`)).join(" | ")}\n${lines.join("\n")}${wholeOf(set, query, kept, found.length, ledger, from)}`;
}

/** What the groups come to together, a figure of its own: what is to be said first when "how many" is asked with its parts.
 *  Not where the set says that its groups do not add up (`needs`: a component's units and the next one's). */
function wholeOf(set: AskSet, query: ReturnType<typeof queryOf>["query"], kept: readonly Row[], groups: number, ledger: Ledger, from: string): string {
  // the same part is met again at the next stage: its pieces are what was handled there, and a unit is no second unit
  const stages = new Set(kept.map((r) => r.stage).filter((s) => !isEmpty(s))).size > 1;
  const adds = query.groupBy?.length && groups > 1 && !set.needs.some((c) => query.groupBy!.includes(c)) ? (query.measures ?? []).filter((m) => m.agg === "sum" && !(stages && m.field === "units")) : [];
  if (!adds.length) return "";
  const whole = runQuery([...kept], { source: query.source, measures: adds }, {} as Ctx)[0], formats = formatsOf(query);
  return `\nAll of them together${stages ? ", a piece counted at each stage it passed" : ""}: ${adds.map((m) => `${labelOf(query, m.id)} ${ledger.figure(whole?.[m.id], formats[m.id] ?? "int", `${labelOf(query, m.id)}, all together`, from)}`).join(", ")}. Asked how many, say this too, not its parts alone.`;
}

export function cellOf(v: unknown, id: string, f: Format, label: string, ledger: Ledger, names: Names, from?: string, none = "not known"): string {
  if (isEmpty(v)) return none;
  if (f === "day" || typeof v === "number") return ledger.figure(v, f === "text" ? "num" : f, label, from);
  const said = f === "line" ? formatValue(v, "line") : String(v);
  const k = HIDDEN[id];
  if (k && (k === "C" || /\p{N}/u.test(said))) return ledger.name(k, said);
  return ledger.text(names.hidden(said, ledger, true), label, from, said);
}

const whereWords = (i: AskIn, ledger: Ledger, real: boolean): string => (i.where ?? []).map((w) => {
  const c = columnOf(askSet(i.set)!, w.column);
  const vals = (w.values ?? []).map((v) => (real ? ledger.nameOf(v)?.label : ledger.nameOf(v) && bareSymbol(v)) ?? (ledger.figureOf(String(v)) ? formatValue(ledger.figureOf(String(v))!.v, c.format) : formatValue(v, c.format))).join(" / ");
  return `${c.label} ${w.op.replace(/_/g, " ")}${vals ? ` ${vals}` : ""}`;
}).join(", ");

/** Perhaps nothing fits because the word is another one here: then those that stand in the column are named. */
function noneOf(i: AskIn, rows: readonly Row[], ledger: Ledger, names: Names): string {
  const set = askSet(i.set)!, out: string[] = [];
  for (const w of i.where ?? []) {
    if (w.op !== "is" || HIDDEN[w.column]) continue;
    const c = columnOf(set, w.column);
    if (c.format !== "text" && c.format !== "line") continue;
    const there = [...new Set(rows.map(noMachine).map((r) => String((isEmpty(r[w.column]) ? set.none?.[w.column] : r[w.column]) ?? "")).filter(Boolean))].sort();
    if (there.length && there.length <= CHOICES && !(w.values ?? []).some((v) => there.some((t) => same(t) === same(v)))) out.push(` "${w.column}" is one of: ${there.map((t) => ledger.text(names.hidden(t, ledger, true), c.label, undefined, t)).join("; ")}.`);
  }
  return out.join("");
}
