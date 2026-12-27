// Plans, "Compare with a list" (#1325): a list of orders somebody sent, pasted from Excel or read out of its file, beside
// the plan in the app. It says what is only there, only here and different; it changes nothing. Pure.
import { formatFigure } from "./format";
import { LINE_NAME, PRODUCT_LINES, type ProductLine } from "./lines";

/** An order of the plans as the app has it, the closed and the cancelled ones too. */
export interface PlanOrderRow { mo: string; line: ProductLine; month: string; qty: number; left: number }
export interface ListRow { mo: string; qty: number | null }
export interface ReadList { rows: ListRow[]; /** Lines with no order number in them, the heads left out. */ unread: number; /** The quantity's own head, when the list has one. */ qtyHead: string | null }

/** An order's number: "PF01/MO/48311-002", or its own part alone. */
const MO = /^(?:[A-Z]{1,4}\d{0,3}\/[A-Z]{1,4}\/)?\d{4,6}(?:-\d{1,3})?$/i;
const MO_HEAD = /^(mo|m\.o\.?|mo ?(no|number|#)\.?|order|orders|order ?(no|number|#)\.?|manufacturing order|production order|أمر|الأوردر|رقم الأمر)$/i;
const QTY_HEAD = /^(qty|qty\.|quantity|q'ty|required|req|req\.|planned|plan ?qty|total ?qty|units|الكمية|كمية|العدد)$/i;
const cellsOf = (line: string): string[] => (line.includes("\t") ? line.split("\t") : line.includes(";") ? line.split(";") : /\s{2,}/.test(line.trim()) ? line.trim().split(/\s{2,}/) : line.includes(",") && !/\d,\d{3}(\D|$)/.test(line) ? line.split(",") : line.trim().split(/\s+/)).map((c) => c.trim().replace(/^"|"$/g, ""));
const numberOf = (c: string | undefined): number | null => { const s = (c ?? "").replace(/(\d),(?=\d{3}\b)/g, "$1"); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
/** The number that names an order: what stands after its series, so "48311" and "PF01/MO/48311" are one. */
export const moTail = (mo: string) => mo.trim().toUpperCase().split("/").at(-1)!;

/** The orders of a pasted list: the column that reads as order numbers, and the quantity's by its head, else the first
 *  column after it that holds figures on most of its rows. An order written twice is one, its quantities added. */
export function readList(text: string): ReadList {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).map(cellsOf), width = Math.max(0, ...lines.map((l) => l.length));
  const cols = Array.from({ length: width }, (_, i) => i);
  const headAt = lines.findIndex((l) => l.some((c) => MO_HEAD.test(c)) && l.some((c) => QTY_HEAD.test(c))), head = headAt < 0 ? null : lines[headAt];
  const moCol = head ? head.findIndex((c) => MO_HEAD.test(c)) : cols.map((i) => ({ i, x: lines.filter((l) => MO.test(l[i] ?? "")).length })).sort((a, b) => b.x - a.x || a.i - b.i)[0]?.i ?? -1;
  const body = (head ? lines.slice(headAt + 1) : lines).filter((l) => MO.test(l[moCol] ?? ""));
  const filled = (i: number) => body.filter((l) => numberOf(l[i]) !== null).length;
  const after = [...cols.filter((i) => i > moCol), ...cols.filter((i) => i < moCol)];
  const qtyCol = head ? head.findIndex((c) => QTY_HEAD.test(c)) : after.find((i) => body.length > 0 && filled(i) * 2 > body.length) ?? -1;
  const by = new Map<string, ListRow>();
  for (const l of body) {
    const mo = l[moCol].toUpperCase(), qty = numberOf(l[qtyCol]), had = by.get(mo);
    by.set(mo, had ? { mo, qty: had.qty === null ? qty : had.qty + (qty ?? 0) } : { mo, qty });
  }
  const heads = head ? headAt + 1 : lines.filter((l) => !MO.test(l[moCol] ?? "") && l.some((c) => MO_HEAD.test(c) || QTY_HEAD.test(c))).length;
  return { rows: [...by.values()], unread: Math.max(0, lines.length - heads - body.length), qtyHead: head ? head[qtyCol] : null };
}

/** An order of the app over the months it stands in: one that was moved in part has a row in each. */
interface Mine { mo: string; line: ProductLine; qty: number; left: number; months: string[] }
function mineOf(orders: readonly PlanOrderRow[]): { exact: Map<string, Mine>; tail: Map<string, Mine | null> } {
  const exact = new Map<string, Mine>(), tail = new Map<string, Mine | null>();
  for (const o of orders) {
    const k = o.mo.trim().toUpperCase(), had = exact.get(k);
    if (had) { had.qty += o.qty; had.left += o.left; had.months.push(o.month); } else exact.set(k, { mo: o.mo, line: o.line, qty: o.qty, left: o.left, months: [o.month] });
  }
  // a number two series share names neither of them
  for (const [k, m] of exact) { const t = moTail(k); tail.set(t, tail.has(t) ? null : m); }
  return { exact, tail };
}

export type DiffKind = "missing" | "cancelled" | "line" | "qty" | "ours" | "same";
export interface DiffRow { key: string; mo: string; kind: DiffKind; theirs: number | null; ours: number | null; words: string; /** The app has a page for it. */ line: ProductLine | null }
/** What the list is held against: a line, and one month plan of it ("" = every open order of the line). */
export interface Against { line: ProductLine; month: string }

/** The line and the month plan most of the list's orders stand in. */
export function againstOf(list: readonly ListRow[], orders: readonly PlanOrderRow[]): Against | null {
  const { exact, tail } = mineOf(orders), at = new Map<string, number>();
  for (const r of list) { const m = exact.get(r.mo) ?? tail.get(moTail(r.mo)); if (m) for (const month of m.months) at.set(`${m.line}|${month}`, (at.get(`${m.line}|${month}`) ?? 0) + 1); }
  const best = [...at].sort((a, b) => b[1] - a[1])[0];
  if (!best) return null;
  const [line, month] = best[0].split("|");
  return { line: line as ProductLine, month };
}

const ORDER: readonly DiffKind[] = ["missing", "cancelled", "line", "qty", "ours", "same"];
export function compareList(list: readonly ListRow[], orders: readonly PlanOrderRow[], against: Against): DiffRow[] {
  const { exact, tail } = mineOf(orders), named = new Set<string>(), out: DiffRow[] = [];
  for (const r of list) {
    const m = exact.get(r.mo) ?? tail.get(moTail(r.mo)) ?? null;
    if (!m) { out.push({ key: r.mo, mo: r.mo, kind: "missing", theirs: r.qty, ours: null, words: tail.get(moTail(r.mo)) === null ? "Two orders here end in this number: write it whole" : "Not in our plans", line: null }); continue; }
    named.add(m.mo.toUpperCase());
    const months = [...new Set(m.months)].filter(Boolean).join(" and "), base = { key: m.mo, mo: m.mo, theirs: r.qty, ours: m.qty, line: m.line };
    if (m.qty <= 0) out.push(r.qty === 0 ? { ...base, kind: "same", words: "Cancelled in both" } : { ...base, kind: "cancelled", words: "Cancelled here" });
    else if (m.line !== against.line) out.push({ ...base, kind: "line", words: `Here on the plan of the ${LINE_NAME[m.line]}` });
    else {
      const state = m.left <= 0 ? "finished here" : "", away = against.month && !m.months.includes(against.month) ? `here on the plan of ${months || "no month"}` : "";
      const also = [state, away].filter(Boolean).join(", "), diff = r.qty === null ? 0 : r.qty - m.qty;
      const words = [diff ? `${formatFigure(Math.abs(diff))} ${diff > 0 ? "more" : "fewer"} in their list` : "", also].filter(Boolean).join("; ") || "The same";
      out.push({ ...base, kind: diff ? "qty" : "same", words: words.charAt(0).toUpperCase() + words.slice(1) });
    }
  }
  for (const m of exact.values()) {
    if (named.has(m.mo.toUpperCase()) || m.line !== against.line || m.qty <= 0 || (against.month ? !m.months.includes(against.month) : m.left <= 0)) continue;
    out.push({ key: m.mo, mo: m.mo, kind: "ours", theirs: null, ours: m.qty, words: m.left <= 0 ? "Not in their list; finished here" : "Not in their list", line: m.line });
  }
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.mo.localeCompare(b.mo));
}

/** The month plans of a line, the newest first is the caller's order: what a list can be held against. */
export const monthsOf = (orders: readonly PlanOrderRow[], line: ProductLine): string[] => [...new Set(orders.filter((o) => o.line === line && o.month).map((o) => o.month))];
export const linesOf = (orders: readonly PlanOrderRow[]): ProductLine[] => PRODUCT_LINES.filter((l) => orders.some((o) => o.line === l));
/** The differences as text for a message, a line each. */
export const diffText = (rows: readonly DiffRow[]): string => rows.filter((r) => r.kind !== "same").map((r) => [r.mo, r.theirs === null ? "" : `their list ${formatFigure(r.theirs)}`, r.ours === null ? "" : `the app ${formatFigure(r.ours)}`, r.words.toLowerCase()].filter(Boolean).join(", ")).join("\n");
