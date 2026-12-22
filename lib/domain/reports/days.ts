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

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const fmt = (n: number) => formatNumber(Math.round(n));

/** The cell as the engine writes a department's figure (lib/tracking/engine/report/format.ts `pcsCell`): the units,
 *  or "N units + M pcs" / "M pcs" when pieces made no whole unit. */
export function madeCell(units: number | null, pieces: number | null): number | string | null {
  if (!pieces) return units;
  return `${units && units > 0 ? `${fmt(units)} units + ` : ""}${fmt(pieces)} pcs`;
}

/** The pieces of a cell by part, a line a part ("Part 1 DM box: 284"): a period's days added up part by part. */
const partLines = (t: unknown): [string, number][] => (typeof t === "string" && t ? t.split("\n") : []).map((l) => { const at = l.lastIndexOf(": "); return [l.slice(0, at), Number(l.slice(at + 2))]; });
export function addParts(...texts: unknown[]): string | null {
  const sum = new Map<string, number>();
  for (const t of texts) for (const [name, n] of partLines(t)) sum.set(name, (sum.get(name) ?? 0) + n);
  return [...sum].map(([name, n]) => `${name}: ${n}`).join("\n") || null;
}

/** The longest cell of parts: an Excel link shows at most 255 characters. */
const PARTS_MAX = 250;
/** The parts' common words cut short, for a cell of many parts. */
const shortWords = (w: string) => w.replace(/\b(vertical|member)\b/gi, "").replace(/mounting/gi, "mtg").replace(/bracket/gi, "brkt").replace(/\s+/g, " ").trim() || w;
/** Whether a cell's words are its parts (`partsCell`), a line each, and no other text of several lines. */
export const isPartsCell = (t: string): boolean => t.includes("\n") && t.split("\n").every((l) => /: [\d,]+$/.test(l));
/** A cell of several parts as its parts, a line each, the most first (Beda 22-12: "1,500 pcs" of different parts says
 *  little), in place of their one sum; null when one part (or none) made it. The name is the parts map's without its
 *  number, notes and size, and without DM / SM where that tells no two parts of the cell apart. A cell too long
 *  cuts its words short; what still does not fit is the last line's "others". */
export function partsCell(parts: unknown): string | null {
  const all = partLines(parts).sort((a, b) => b[1] - a[1]);
  if (all.length < 2) return null;
  const own = all.map(([n]) => n.replace(/^Part [\d\s,|/+&-]*\s(?=[^\d\s])/, "")); // a part with no name keeps "Part 12"
  const kept = own.map((n) => n.replace(/\s*\([^)]*\)/g, "").replace(/\s+2\.3\b/g, "").replace(/\s+(DMB|SMB)$/, "").trim() || n);
  const bare = kept.map((n) => n.replace(/^(DM|SM)\s+/, ""));
  const twice = (names: string[], i: number) => names.filter((y) => y === names[i]).length > 1;
  const name = own.map((n, i) => (!twice(bare, i) ? bare[i] : !twice(kept, i) ? kept[i] : !twice(own, i) ? n : all[i][0])); // cut only as far as the cell's parts stay apart
  const written = (short: (w: string) => string) => all.map(([, n], i) => { const w = short(name[i]); return `${w[0].toUpperCase()}${w.slice(1)}: ${fmt(n)}`; });
  const full = written((w) => w), lines = full.join("\n").length <= PARTS_MAX ? full : written(shortWords);
  let fit = lines.length;
  const text = () => (fit === lines.length ? lines : [...lines.slice(0, fit), `Others (${lines.length - fit}): ${fmt(all.slice(fit).reduce((t, [, n]) => t + n, 0))}`]).join("\n");
  while (fit > 1 && text().length > PARTS_MAX) fit--;
  return text();
}

/** A derived column of one row, as its Excel formula reads it (lib/domain/reports/formulas.ts `rowCalc`); a `capped`
 *  one reads the rows beside it (`capped` below). */
function rowValue(c: Calc, r: Row): number | null {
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
      if (f === rule.cell?.parts) had[f] = addParts(had[f], v);
      else if (rule.add.includes(f)) { const a = num(had[f]), b = num(v); had[f] = a === null && b === null ? (isEmpty(had[f]) ? v : had[f]) : (a ?? 0) + (b ?? 0); }
      else if (!rule.key.includes(f) && !isEmpty(v)) had[f] = v; // the latest day's that holds one
    }
  }
  const rows = [...out.values()];
  if (rule.cell) {
    const { field, units, pieces, parts, format } = rule.cell;
    for (const r of rows) {
      if (isEmpty(r[field])) continue; // no such stage on any day
      const shown = (parts && partsCell(r[parts])) || madeCell(num(r[units]), num(r[pieces]));
      r[field] = shown;
      r[format] = typeof shown === "number" ? "int" : "text";
    }
  }
  const calcs = src.columns.filter((c) => c.calc);
  for (const c of calcs) if (c.calc!.op !== "capped") for (const r of rows) r[c.id] = rowValue(c.calc!, r);
  for (const c of calcs) if (c.calc!.op === "capped") { const v = rows.map((r) => capped(c.calc!, r, rows)); rows.forEach((r, i) => { r[c.id] = v[i]; }); }
  return rows;
}
