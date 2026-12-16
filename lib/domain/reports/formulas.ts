// The one rule of a report file's formulas (ADR 0107 §11-12, #883, #890; Beda 16-12: "every Excel the app gives is
// formulas"). The file keeps its inputs once, as values, on its Data sheet: every source row a figure reads, as the
// source gave it (the engine's figures of a row are inputs: a paper's pieces made into whole units is the engine's rule,
// never an Excel one). Everything the report derives from them is a formula over those cells: a source's derived column
// (its `calc`) on the Data sheet itself, a figure read off a row a reference to its cell, and a measure (sum, count,
// distinct, avg, min, max, first, last, ratio) the same aggregate over the Data rows its query keeps (its `where` and its
// group's values). Pure: the Excel writer hands it where each field's cells are.

import { sourceOf, type Calc } from "./sources";
import type { Condition, Query } from "./spec";
import { fillRaw, isEmpty, type Ctx, type Row } from "./template";

/** Where a figure of a view comes from (set by the runner when it runs for the file): a field of a row its query gave
 *  (a source row, or an aggregate row and one of its measures), or the sum of a field over its query's rows that hold
 *  these values (a tree node's figure). `where` = the query's conditions with the report's filter words filled in;
 *  null when one reads a row's own field (it has no formula then). */
export type Src =
  | { q: Query; field: string; row: Row; where: Condition[] | null }
  | { q: Query; field: string; eq: readonly [string, unknown][]; where: Condition[] | null };

/** Where the Data sheet holds a query's rows: a field's cells as one range, a row's cell. */
export interface DataRefs {
  range(field: string): string | null;
  cell(row: Row, field: string): string | null;
  /** How many rows it holds (none: a figure over them stays the app's value). */
  rows: number;
  /** The file's period cells (#948): every figure over these rows counts only the days between From and To (an empty
   *  cell = no bound); `field` = the rows' day as a date (a column of the Data sheet). */
  period?: { field: string; from: string; to: string };
}

/** The column of the Data sheet that holds a period source's day as a date (#948): read by the period cells. */
export const DAY_DATE = "dayDate";
/** A query's rows that follow the file's period cells (#948): a period source's own rows (not a window, not a day
 *  before), by its day column; null for the others. */
export function periodField(q: Query): string | null {
  const s = sourceOf(q.source);
  if (!s || s.grain !== "period" || q.window !== undefined || q.offset) return null;
  return s.columns.find((c) => c.format === "day")?.id ?? null;
}
/** A day written yyyy-mm-dd as an Excel date, in any language's Excel (no DATEVALUE, which reads the locale). */
export const dateOfText = (cell: string) => `IF(${cell}="","",DATE(LEFT(${cell},4),MID(${cell},6,2),MID(${cell},9,2)))`;

/** A text as an Excel literal. */
export const literal = (s: string) => `"${s.replace(/"/g, '""')}"`;
/** A text as a COUNTIFS criterion matches it exactly: its wildcards (~ * ?) escaped. */
const plain = (s: string) => s.replace(/[~*?]/g, (c) => `~${c}`);

/** A derived column of one row (sum, sub, div) over its operands' cells; null for one that reads other rows (capped). */
export function rowCalc(c: Calc, refs: readonly string[]): string | null {
  if (!refs.length) return null;
  const r = (x: string) => (c.round === undefined ? x : `ROUND(${x},${c.round})`);
  if (c.op === "sum") return r(c.w?.length === refs.length ? refs.map((x, k) => `N(${x})*${c.w![k]}`).join("+") : `SUM(${refs.join(",")})`);
  if (refs.length !== 2 || c.op === "capped") return null;
  const [a, b] = refs;
  if (c.op === "div") return `IF(OR(${a}="",N(${b})=0),"",${r(`${a}/${b}`)})`;
  return `IF(OR(${a}="",${b}=""),"",${r(c.op === "left" ? `MAX(0,${a}-${b})` : `${a}-${b}`)})`;
}

/** A `capped` column's cell on the Data sheet: over the rows of the same `by` values whose first operand is not empty,
 *  Σ min(first, second) ÷ Σ second (the engine's done ÷ need of a department row); empty when the second is 0 or empty. */
export function cappedCalc(c: Calc, row: Row, d: DataRefs): string | null {
  const [u, t] = c.of.map((f) => d.range(f)), tc = d.cell(row, c.of[1]);
  const by = (c.by ?? []).map((f) => ({ r: d.range(f), v: row[f] }));
  if (!u || !t || !tc || by.some((b) => !b.r)) return null;
  const mask = [...by.map((b) => same(b.r!, b.v)), `(${u}<>"")`].join("*");
  return `IF(N(${tc})=0,"",SUMPRODUCT(${mask},(${u}<${t})*${u}+(${u}>=${t})*${t})/(SUMPRODUCT(${mask}*1)*${tc}))`;
}

/** Whether a range's cells equal a value as the runner compares them: by their words (a figure and its text alike). */
const same = (R: string, v: unknown) => (isEmpty(v) ? `(${R}="")` : `((${R}&"")=${literal(String(v))})`);

/** One condition as a 0/1 array over the rows (`arr`) and, where COUNTIFS can take it, as a range and its criterion. */
interface Term { arr: string; crit: [string, string] | null }

function termOf(c: Condition, d: DataRefs): Term | null {
  const R = d.range(c.field);
  if (!R) return null;
  const v = c.value;
  const one = (x: unknown) => same(R, x);
  const crit = (op: "=" | "<>", x: unknown): string => (isEmpty(x) ? (op === "=" ? '""' : '"<>"') : literal(`${op}${plain(String(x))}`));
  switch (c.op) {
    case "eq": return { arr: one(v), crit: [R, crit("=", v)] };
    case "ne": return { arr: `(1-${one(v)})`, crit: [R, crit("<>", v)] };
    case "empty": return { arr: `(${R}="")`, crit: [R, '""'] };
    case "notEmpty": return { arr: `(${R}<>"")`, crit: [R, '"<>"'] };
    case "in": case "notIn": {
      const vals = Array.isArray(v) ? v : [];
      if (!vals.length) return { arr: c.op === "in" ? `(${R}<>${R})` : `(${R}=${R})`, crit: null };
      return { arr: `((${vals.map(one).join("+")})${c.op === "in" ? ">" : "="}0)`, crit: null };
    }
    case "contains": {
      const s = isEmpty(v) ? "" : String(v);
      return s ? { arr: `ISNUMBER(SEARCH(${literal(plain(s))},${R}))`, crit: [R, literal(`*${plain(s)}*`)] } : { arr: `(${R}=${R})`, crit: null };
    }
    case "gt": case "gte": case "lt": case "lte": {
      const x = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
      const op = { gt: ">", gte: ">=", lt: "<", lte: "<=" }[c.op];
      if (!Number.isFinite(x)) return { arr: `(${R}<>${R})`, crit: null };
      return { arr: `ISNUMBER(${R})*(${R}${op}${x})`, crit: [R, literal(`${op}${x}`)] };
    }
  }
}

/** The file's period cells as two conditions on the rows' date (#948); an empty cell bounds nothing. */
function periodTerms(d: DataRefs): Term[] {
  const p = d.period, R = p ? d.range(p.field) : null;
  if (!p || !R) return [];
  return [
    { arr: `((${p.from}="")+(N(${R})>=N(${p.from}))>0)`, crit: [R, `IF(${p.from}="","<>",">="&N(${p.from}))`] },
    { arr: `((${p.to}="")+(N(${R})<=N(${p.to}))>0)`, crit: [R, `IF(${p.to}="","<>","<="&N(${p.to}))`] },
  ];
}

/** A query's conditions with the report's filter words filled in, as the runner reads them; null when one reads a row's
 *  own field (`{mo}`): no formula then. */
export function resolvedWhere(q: Query, ctx: Ctx): Condition[] | null {
  const want = (w: unknown): unknown => {
    if (typeof w !== "string") return w;
    if (/\{(?!\$)/.test(w)) throw new Error("row slot");
    return fillRaw(w, {}, ctx) || (w.includes("{") ? "" : w);
  };
  try {
    return (q.where ?? []).map((c) => ({ ...c, ...(c.value !== undefined ? { value: (Array.isArray(c.value) ? c.value.map(want) : want(c.value)) as Condition["value"] } : {}) }));
  } catch { return null; }
}

/** A figure's formula over the Data sheet, or null (it stays the app's value): a row's own field is its cell (when it
 *  holds a figure), a measure the same aggregate over the rows its query keeps. */
export function srcFormula(src: Src, d: DataRefs): string | null {
  if (!d.rows) return null;
  const q = src.q;
  if ("row" in src) {
    const m = q.measures?.find((x) => x.id === src.field);
    if (!q.measures?.length) return typeof src.row[src.field] === "number" || isFormulaField(q, src.field) ? d.cell(src.row, src.field) : null;
    if (!m || !src.where) return null;
    const eq = (q.groupBy ?? []).map((f) => [f, src.row[f]] as const);
    if (m.agg === "ratio") {
      const a = q.measures.find((x) => x.id === m.of), b = q.measures.find((x) => x.id === m.to);
      const fa = a && a.agg !== "ratio" ? aggregate(a.agg, a.field, [...src.where, ...eqConds(eq)], d) : null;
      const fb = b && b.agg !== "ratio" ? aggregate(b.agg, b.field, [...src.where, ...eqConds(eq)], d) : null;
      return fa && fb ? `IF(OR((${fa})="",(${fb})="",N(${fb})=0),"",(${fa})/(${fb}))` : null;
    }
    return aggregate(m.agg, m.field, [...src.where, ...eqConds(eq)], d);
  }
  if (!src.where) return null;
  return aggregate("sum", src.field, [...src.where, ...eqConds(src.eq)], d);
}

/** A source column the Data sheet writes as a formula (its `calc`): read by reference even while its value is empty. */
const isFormulaField = (q: Query, field: string) => !!sourceOf(q.source)?.columns.find((c) => c.id === field)?.calc;

const eqConds = (eq: readonly (readonly [string, unknown])[]): Condition[] => eq.map(([field, value]) => ({ field, op: "eq", value: isEmpty(value) ? "" : (value as string | number) }));

/** An aggregate of a field over the Data rows the conditions keep, as the runner's `aggregate` reads them. */
function aggregate(agg: string, field: string | undefined, conds: readonly Condition[], d: DataRefs): string | null {
  const terms = conds.map((c) => termOf(c, d));
  if (terms.some((t) => !t)) return null;
  const T = [...(terms as Term[]), ...periodTerms(d)];
  const R = field ? d.range(field) : null;
  if (field && !R) return null;
  const mask = T.length ? T.map((t) => t.arr).join("*") : null;
  // a count of rows: any column's range
  const any = R ?? d.range(conds[0]?.field ?? "") ?? null;
  switch (agg) {
    case "count":
      if (!field) return mask ? `SUMPRODUCT(${mask}*1)` : any ? `ROWS(${any})` : String(d.rows);
      return mask ? `SUMPRODUCT(${mask}*(${R}<>""))` : `SUMPRODUCT((${R}<>"")*1)`;
    case "sum":
      return mask ? `IF(SUMPRODUCT(${mask}*ISNUMBER(${R}))=0,"",SUMPRODUCT(${mask}*1,${R}))` : `IF(COUNT(${R})=0,"",SUM(${R}))`;
    case "avg":
      return mask ? `IF(SUMPRODUCT(${mask}*ISNUMBER(${R}))=0,"",SUMPRODUCT(${mask}*1,${R})/SUMPRODUCT(${mask}*ISNUMBER(${R})))` : `IF(COUNT(${R})=0,"",AVERAGE(${R}))`;
    case "min": case "max":
      return `IFERROR(_xlfn.AGGREGATE(${agg === "max" ? 14 : 15},6,${R}/(${mask ? `${mask}*` : ""}ISNUMBER(${R})),1),"")`;
    case "first":
      return `IFERROR(INDEX(${R},MATCH(1,INDEX(${mask ? `${mask}*` : ""}(${R}<>"")*1,0),0)),"")`;
    case "last":
      return `IFERROR(LOOKUP(2,1/(${mask ? `${mask}*` : ""}(${R}<>"")),${R}),"")`;
    case "distinct": {
      if (!mask) return `SUMPRODUCT((${R}<>"")/(COUNTIF(${R},${R}&"")+(${R}="")))`;
      if (T.some((t) => !t.crit)) return null;
      const crits = T.map((t) => `,${t.crit![0]},${t.crit![1]}`).join("");
      return `SUMPRODUCT(${mask}*(${R}<>"")/(COUNTIFS(${R},${R}&""${crits})+1-${mask}*(${R}<>"")))`;
    }
    default: return null;
  }
}
