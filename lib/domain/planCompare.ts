// Plans, "Compare with a list" (#1325): a list of orders somebody sent, pasted from Excel or read out of its file, beside
// the plan in the app. It says what is only there, only here and different; it changes nothing. Pure.
import { formatFigure } from "./format";
import { LINE_NAME, type ProductLine } from "./lines";

/** An order of the plans as the app has it, the closed and the cancelled ones too. */
export interface PlanOrderRow { mo: string; /** Its BoM, a panel's or a box's FG. */ bom?: string; line: ProductLine; month: string; qty: number; left: number }
export interface ListRow { mo: string; qty: number | null }
/** A column of figures in the list: its head, else its place. */
export interface ListColumn { at: number; name: string }
export interface ReadList { rows: ListRow[]; /** Lines with no order number in them, the heads left out. */ unread: number; /** The columns a quantity can be read from, and the one read (null = none). */ columns: ListColumn[]; qtyAt: number | null }

/** An order's number: "PF01/MO/48311-002", or its own part alone; a plan row of two boxes holds both, "+" between them. */
const ONE = String.raw`(?:[A-Z]{1,4}\d{0,3}\/[A-Z]{1,4}\/)?\d{4,6}(?:-\d{1,3})?`, MO = new RegExp(`^${ONE}(?:\\+${ONE})*$`, "i");
const MO_HEAD = /^(mo|m\.o\.?|mo ?(no|number|#)\.?|order|orders|order ?(no|number|#)\.?|manufacturing order|production order|أمر|الأمر|الأوردر|الاوردر|رقم (الأمر|الامر|الأوردر|الاوردر))$/i;
/** The heads a quantity goes by, the plainest first. */
const QTY_HEADS = [/^(qty|quantity|q'ty|الكمية|كمية|العدد|عدد)\.?$/i, /^(total|order(ed)?|plan(ned)?|req(uired)?|mo|delivery) ?(qty|quantity|q'ty)\.?$/i, /^(planned|required|req|units|pcs|pieces)\.?$/i];
const isHead = (c: string) => MO_HEAD.test(c) || QTY_HEADS.some((h) => h.test(c));

/** Arabic figures as the others, and a figure's thousands joined: "1,200" is one figure, the comma after an order's
 *  number is not of it. */
const plain = (line: string) => line.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[٬،]/g, ",").replace(/(?<![\d,\-/])\d{1,3}(?:,\d{3})+(?![\d,])/g, (n) => n.replace(/,/g, ""));
function cellsOf(raw: string): string[] {
  const line = plain(raw).replace(/\s*\+\s*/g, "+").trimEnd();
  const cut = line.includes("\t") ? line.split("\t")
    : /[;|]/.test(line) ? line.split(/[;|]/) : line.includes(",") ? line.split(",") : /\S\s{2,}\S/.test(line) ? line.trim().split(/\s{2,}/) : line.trim().replace(/(?<=\d)\s*[:=]\s*|(?<=\d)\s+[-–x×*]\s+/g, " ").split(/\s+/);
  return cut.map((c) => c.trim().replace(/^"|"$/g, "").replace(/(?<=\S)[:,.]$/, ""));
}
const numberOf = (c: string | undefined): number | null => { const n = /^(\d+(?:\.\d+)?)\s*(?:pcs?|pieces?|units?|nos?|ea|قطع|قطعة|وحدة|وحدات)?$/i.exec(c ?? ""); return n ? Number(n[1]) : null; };
/** The number that names an order: what stands after its series, so "48311" and "PF01/MO/48311" are one. */
export const moTail = (mo: string) => mo.trim().toUpperCase().split("/").at(-1)!;
const tidy = (mo: string) => mo.toUpperCase().replace(/\s*\+\s*/g, "+").trim();

/** An order of the app over the months it stands in: one that was moved in part has a row in each. */
interface Mine { mo: string; line: ProductLine; qty: number; left: number; months: string[] }
export interface PlanIndex { all: Mine[]; /** By the whole number, by its own part (null = two orders share it), and an order's parts by the number before the dash. */ exact: Map<string, Mine>; tail: Map<string, Mine | null>; parts: Map<string, Mine[]> }
export function planIndex(orders: readonly PlanOrderRow[]): PlanIndex {
  const x: PlanIndex = { all: [], exact: new Map(), tail: new Map(), parts: new Map() };
  for (const o of orders) {
    const k = tidy(o.mo), had = x.exact.get(k);
    if (had) { had.qty += o.qty; had.left += o.left; had.months.push(o.month); continue; }
    const m: Mine = { mo: o.mo, line: o.line, qty: o.qty, left: o.left, months: [o.month] };
    x.all.push(m); x.exact.set(k, m);
    // a plan row of two boxes answers to either's number
    for (const one of k.split("+")) {
      const t = moTail(one), of = /^(.+)-\d+$/.exec(t)?.[1];
      x.tail.set(t, x.tail.has(t) ? null : m);
      if (of) x.parts.set(of, [...(x.parts.get(of) ?? []), m]);
    }
  }
  return x;
}
const orderOf = (x: PlanIndex, mo: string) => x.exact.get(tidy(mo)) ?? x.tail.get(moTail(tidy(mo).split("+")[0])) ?? null;
/** The orders a number names: itself, else the parts it was split into. */
const namedBy = (x: PlanIndex, mo: string): Mine[] => { const m = orderOf(x, mo); return m ? [m] : mo.includes("/") && x.tail.has(moTail(mo)) ? [] : x.parts.get(moTail(mo)) ?? []; };

/** The orders of a pasted list. Their column is the one headed so, else the one with the most numbers the app knows; the
 *  quantity's is the one headed so, else the one that agrees with the app most, else the first figures after the order.
 *  `pick` reads the quantity from another column (-1 = from none). An order written twice is one, its quantities added. */
export function readList(text: string, x: PlanIndex = planIndex([]), pick?: number): ReadList {
  const knows = (c: string | undefined) => !!c && MO.test(c) && namedBy(x, c).length > 0;
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).map(cellsOf).flatMap((l) => {
    // several orders on one line, and nothing else
    const said = l.filter(Boolean), orders = said.length > 1 && said.every((c) => MO.test(c)) && (said.filter(knows).length > 1 || (said.length > 2 && !said.some(knows)));
    return orders ? said.map((c) => [c]) : [l];
  });
  const cols = Array.from({ length: Math.max(0, ...lines.map((l) => l.length)) }, (_, i) => i), withOrder = lines.filter((l) => l.some((c) => MO.test(c)));
  // a head cut at its blanks into more cells than the rows under it names none of their columns
  const head = lines.find((l) => l.some(isHead) && !l.some((c) => MO.test(c)) && withOrder.some((r) => r.length === l.length)) ?? null;
  const count = (i: number, of: (c: string) => boolean) => withOrder.filter((l) => l[i] && of(l[i])).length;
  const score = (i: number) => [head && MO_HEAD.test(head[i] ?? "") && count(i, (c) => MO.test(c)) ? 1 : 0, count(i, knows), count(i, (c) => MO.test(c) && c.includes("/")), count(i, (c) => MO.test(c))];
  const moCol = cols.map((i) => ({ i, s: score(i) })).filter((c) => c.s[3] > 0).sort((a, b) => b.s.map((n, k) => n - a.s[k]).find((n) => n !== 0) ?? a.i - b.i)[0]?.i ?? -1;
  const body = withOrder.filter((l) => MO.test(l[moCol] ?? ""));
  const figures = [...cols.filter((i) => i > moCol), ...cols.filter((i) => i < moCol)].filter((i) => body.filter((l) => numberOf(l[i]) !== null).length * 2 > body.length);
  const headed = QTY_HEADS.flatMap((h) => figures.filter((i) => h.test(head?.[i] ?? "")))[0];
  const agrees = (i: number) => body.filter((l) => { const of = namedBy(x, l[moCol]); return of.length > 0 && of.reduce((n, m) => n + m.qty, 0) === numberOf(l[i]); }).length;
  const alike = figures.map((i) => ({ i, n: agrees(i) })).sort((a, b) => b.n - a.n)[0], guess = alike?.n ? alike.i : head ? undefined : figures.find((i) => i > moCol);
  const auto = headed ?? guess ?? null, qtyAt = pick === undefined || (pick >= 0 && !figures.includes(pick)) ? auto : pick < 0 ? null : pick;
  const by = new Map<string, ListRow>();
  for (const l of body) {
    const mo = tidy(l[moCol]), qty = qtyAt === null ? null : numberOf(l[qtyAt]), had = by.get(mo);
    by.set(mo, { mo, qty: had ? (had.qty === null ? qty : had.qty + (qty ?? 0)) : qty });
  }
  const heads = lines.filter((l) => l.some(isHead) && !l.some((c) => MO.test(c))).length;
  return { rows: [...by.values()], unread: lines.length - heads - body.length, qtyAt, columns: [...figures].sort((a, b) => a - b).map((at) => ({ at, name: head?.[at] || `Column ${at + 1}` })) };
}

export type DiffKind = "missing" | "cancelled" | "line" | "qty" | "ours" | "same";
export interface DiffRow { key: string; mo: string; kind: DiffKind; theirs: number | null; ours: number | null; words: string; /** The app has a page for it. */ line: ProductLine | null }
/** What the list is held against: a line, and one month plan of it ("" = every open order of the line). */
export interface Against { line: ProductLine; month: string }

/** The line and the month plan most of the list's orders stand in. */
export function againstOf(list: readonly ListRow[], x: PlanIndex): Against | null {
  const at = new Map<string, number>();
  for (const r of list) for (const k of new Set(namedBy(x, r.mo).flatMap((m) => m.months.map((month) => `${m.line}|${month}`)))) at.set(k, (at.get(k) ?? 0) + 1);
  const best = [...at].sort((a, b) => b[1] - a[1])[0];
  if (!best) return null;
  const [line, month] = best[0].split("|");
  return { line: line as ProductLine, month };
}

const ORDER: readonly DiffKind[] = ["missing", "cancelled", "line", "qty", "ours", "same"], upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export function compareList(list: readonly ListRow[], x: PlanIndex, against: Against): DiffRow[] {
  const on = (m: Mine) => m.line === against.line && (!against.month || m.months.includes(against.month));
  const out: DiffRow[] = [], seen = new Map<string, { of: Mine[]; mo: string; qty: number | null }>(), named = new Set<Mine>();
  for (const r of list) {
    const all = namedBy(x, r.mo);
    if (!all.length) { out.push({ key: r.mo, mo: r.mo, kind: "missing", theirs: r.qty, ours: null, words: x.tail.get(moTail(r.mo)) === null ? "Two orders here end in this number: write it whole" : "Not in our plans", line: null }); continue; }
    // an order split into parts is read over its parts on this plan, else over all of them
    const live = all.length > 1 ? all.filter((m) => m.qty > 0 && on(m)) : all, of = live.length ? live : all;
    const mo = all.length === 1 ? all[0].mo : r.mo, had = seen.get(mo);
    of.forEach((m) => named.add(m));
    // the same order written short and whole, or two boxes of one plan row
    seen.set(mo, { of, mo, qty: had ? (had.qty === null ? r.qty : had.qty + (r.qty ?? 0)) : r.qty });
  }
  for (const { of, mo, qty } of seen.values()) {
    const ours = of.reduce((n, m) => n + m.qty, 0), left = of.reduce((n, m) => n + m.left, 0), months = [...new Set(of.flatMap((m) => m.months))].filter(Boolean).join(" and ");
    const base = { key: mo, mo, theirs: qty, ours, line: of.length === 1 && of[0].mo === mo ? of[0].line : null };
    if (ours <= 0) out.push(qty === 0 ? { ...base, kind: "same", words: "Cancelled in both" } : { ...base, kind: "cancelled", words: "Cancelled here" });
    else if (of.every((m) => m.line !== against.line)) out.push({ ...base, kind: "line", words: `Here on the plan of the ${LINE_NAME[of[0].line]}` });
    else {
      const diff = qty === null ? 0 : qty - ours, split = base.line ? "" : `here in ${of.length} part${of.length === 1 ? "" : "s"}: ${of.map((m) => m.mo.split("/").at(-1)).join(", ")}`;
      const also = [split, left <= 0 ? "finished here" : "", of.some(on) ? "" : `here on the plan of ${months || "no month"}`].filter(Boolean).join(", ");
      out.push({ ...base, kind: diff ? "qty" : "same", words: upper([diff ? `${formatFigure(Math.abs(diff))} ${diff > 0 ? "more" : "fewer"} in their list` : "", also].filter(Boolean).join("; ") || "The same") });
    }
  }
  for (const m of x.all) {
    if (named.has(m) || !on(m) || m.qty <= 0 || (!against.month && m.left <= 0)) continue;
    out.push({ key: m.mo, mo: m.mo, kind: "ours", theirs: null, ours: m.qty, words: m.left <= 0 ? "Not in their list; finished here" : "Not in their list", line: m.line });
  }
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.mo.localeCompare(b.mo));
}

/** The month plans of a line, the newest first is the caller's order: what a list can be held against. */
export const monthsOf = (orders: readonly PlanOrderRow[], line: ProductLine): string[] => [...new Set(orders.filter((o) => o.line === line && o.month).map((o) => o.month))];
/** The differences as text for a message, a line each. */
export const diffText = (rows: readonly DiffRow[]): string => rows.filter((r) => r.kind !== "same").map((r) => [r.mo, r.theirs === null ? "" : `their list ${formatFigure(r.theirs)}`, r.ours === null ? "" : `the app ${formatFigure(r.ours)}`, r.words.toLowerCase()].filter(Boolean).join(", ")).join("\n");
