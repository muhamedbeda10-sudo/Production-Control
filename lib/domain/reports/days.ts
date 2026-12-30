// A day source read over a period (#1212, Beda 20-12: the Production report by period). The engine figures a day; a
// period is its recorded days' own figures added up by the source's `days` rule (lib/domain/reports/sources.ts), never a
// rule of its own: what adds (units, pieces, heads, a target a day) adds, a state (done to date, left, a link's key) is
// the latest day's, and what derives from the added figures (a total, Achieved, the "21 units + 54 pcs" cell) is made
// again from them. Pure.

import { formatNumber } from "@/lib/domain/format";
import type { Calc, SourceDef } from "./sources";
import { isEmpty, type Row } from "./template";

/** One recorded day's rows of a source. */
export interface DayRows { day: string; rows: readonly Row[] }

/** The one day a report and its file stand on: a period of a single day with no production recorded is read on the recorded
 *  day its figures are of (`day`: the last one before it, or the newest when there is none before), so the page, its Excel file and their words name the same day (#1450). A period of several days stays as asked. */
export function onRecordedDay<T extends { day: string; from: string; to: string }>(a: T): T {
  return a.from === a.to && a.day !== a.to ? { ...a, from: a.day, to: a.day } : a;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const fmt = (n: number) => formatNumber(Math.round(n));

/** The cell as the engine writes a department's figure (lib/tracking/engine/report/format.ts `pcsCell`): the units,
 *  or "N units + M pcs" / "M pcs" when pieces made no whole unit. */
export function madeCell(units: number | null, pieces: number | null): number | string | null {
  if (!pieces) return units;
  return `${units && units > 0 ? `${fmt(units)} units + ` : ""}${fmt(pieces)} pcs`;
}

/** A derived column of one row, as its Excel formula reads it (lib/domain/reports/formulas.ts `rowCalc`); a `capped`
 *  one reads the rows beside it (`capped` below). */
export function rowValue(c: Calc, r: Row): number | null {
  const vs = c.of.map((f) => num(r[f]));
  const round = (x: number) => (c.round === undefined ? x : Math.round(x * 10 ** c.round) / 10 ** c.round);
  if (c.op === "sum") return vs.every((v) => v === null) ? null : round(vs.reduce<number>((t, v, k) => t + (v ?? 0) * (c.w?.[k] ?? 1), 0));
  const [a, b] = vs;
  if (a === null || b === null) return null;
  if (c.op === "div") return b === 0 ? null : round(a / b);
  if (c.op === "sub") return round(a - b);
  if (c.op === "left") return round(Math.max(0, a - b));
  return null;
}

/** A `capped` column over the rows of the same `by` values whose first operand is not empty: Σ min(first, second) ÷
 *  (their count × the row's second), as `cappedCalc` writes it in the file. */
function capped(c: Calc, row: Row, rows: readonly Row[]): number | null {
  const [u, t] = c.of, tc = num(row[t]);
  if (!tc) return null;
  const same = rows.filter((x) => (c.by ?? []).every((f) => String(x[f] ?? "") === String(row[f] ?? "")) && !isEmpty(x[u]));
  if (!same.length) return null;
  return same.reduce((s, x) => s + Math.min(num(x[u]) ?? 0, num(x[t]) ?? 0), 0) / (same.length * tc);
}

/** A source's rows over several recorded days, by its `days` rule; null when it has none (it reads the last day). */
export function sumDays(src: SourceDef, days: readonly DayRows[]): Row[] | null {
  const rule = src.days;
  if (!rule) return null;
  const order = [...days].sort((a, b) => a.day.localeCompare(b.day));
  if (rule.kind === "stack") return order.flatMap((d) => d.rows.map((r) => ({ onDay: d.day, ...r })));
  const out = new Map<string, Row>();
  for (const d of order) for (const r of d.rows) {
    const k = rule.key.map((f) => String(r[f] ?? "")).join("\u0000");
    const had = out.get(k);
    if (!had) { out.set(k, { ...r }); continue; }
    for (const [f, v] of Object.entries(r)) {
      if (rule.add.includes(f)) { const a = num(had[f]), b = num(v); had[f] = a === null && b === null ? (isEmpty(had[f]) ? v : had[f]) : (a ?? 0) + (b ?? 0); }
      else if (!rule.key.includes(f) && !isEmpty(v)) had[f] = v; // the latest day's that holds one
    }
  }
  const rows = [...out.values()];
  if (rule.cell) {
    const { field, units, pieces, format } = rule.cell;
    for (const r of rows) {
      if (isEmpty(r[field])) continue; // no such stage on any day
      const shown = madeCell(num(r[units]), num(r[pieces]));
      r[field] = shown;
      r[format] = typeof shown === "number" ? "int" : "text";
    }
  }
  const calcs = src.columns.filter((c) => c.calc);
  for (const c of calcs) if (c.calc!.op !== "capped") for (const r of rows) r[c.id] = rowValue(c.calc!, r);
  for (const c of calcs) if (c.calc!.op === "capped") { const v = rows.map((r) => capped(c.calc!, r, rows)); rows.forEach((r, i) => { r[c.id] = v[i]; }); }
  return rows;
}
