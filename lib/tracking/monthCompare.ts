// Better or worse than before (#1348; R034, docs/system.md): what was handed over this month beside the month before, and
// what each department made beside what it made before, on the same number of the plant's working days on both sides (work
// on a day off counts on neither). Only what compares fairly is compared: a department with papers on fewer than 8 days in
// 10 of either side is named and left out. The figures are the Daily Report's cells and the MTR's own count; nothing is
// worked out again. Pure.
import { componentName } from "@/lib/domain/componentName";
import { addDaysISO, monthTitle, shiftMonthISO } from "@/lib/domain/dateSlicer";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, LINE_WORD, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { plural } from "./orderNeeds";
import { joined } from "./workRules";

/** The working days beside each other while a month cannot be compared, the least of a month that can, and the least share of
 *  a side's days that a department has papers on. */
export const COMPARE = { days: 10, month: 8, papers: 0.8 } as const;

export interface Span { from: string; to: string }
/** Two spans with the same number of working days; `month` = the month to date beside the one before. */
export interface Sides { now: Span; before: Span; days: number; month: boolean }
type Works = (day: string) => boolean;

const upTo = (from: string, to: string): string[] => { const out: string[] = []; for (let d = from; d <= to; d = addDaysISO(d, 1)) out.push(d); return out; };
/** The month of a day up to it, beside as many working days of the month before. */
export function monthSides(day: string, works: Works): Sides | null {
  const from = `${day.slice(0, 7)}-01`, was = shiftMonthISO(from, -1), mine = upTo(from, day).filter(works), theirs = upTo(was, addDaysISO(from, -1)).filter(works), days = Math.min(mine.length, theirs.length);
  return days ? { now: { from, to: mine[days - 1] }, before: { from: was, to: theirs[days - 1] }, days, month: true } : null;
}
/** The last working days up to a day beside as many before them. */
export function lastSides(day: string, works: Works, days: number = COMPARE.days): Sides {
  const back = (to: string) => { let d = to, left = days; for (;;) { if (works(d) && --left <= 0) return d; d = addDaysISO(d, -1); } };
  const from = back(day), to = addDaysISO(from, -1);
  return { now: { from, to: day }, before: { from: back(to), to }, days, month: false };
}
/** Month beside month once enough of it has passed and what is counted reaches back over the whole month before, else the
 *  last working days beside those before them; null where it does not reach back that far. */
export function sidesOf(day: string, first: string, works: Works): Sides | null {
  const month = monthSides(day, works);
  if (month && month.days >= COMPARE.month && first <= month.before.from) return month;
  const last = lastSides(day, works);
  // before `first` nothing was kept here: those days are unknown, not days without work
  return first <= last.before.from ? last : null;
}

export interface Compared { key: string; name: string; line: ProductLine; before: number; now: number; /** Of what it was; null = nothing before. */ share: number | null }
export interface DeptCompared extends Compared { /** Counted in pieces: its parts make no whole unit at the station. */ pieces: boolean; /** Days with papers on each side. */ days: [before: number, now: number] }
const shareOf = (before: number, now: number) => (before > 0 ? (now - before) / before : null);
const inside = (s: Span, day: string) => day >= s.from && day <= s.to;

/** The transformers' components handed over on each side, the largest first. */
export function handedOver(out: readonly { day: string; component: string; qty: number }[], sides: Sides, works: Works): Compared[] {
  const by = new Map<string, Compared>();
  for (const o of out) {
    const side = inside(sides.now, o.day) ? "now" : inside(sides.before, o.day) ? "before" : null;
    if (!side || !works(o.day)) continue;
    const key = o.component.toLowerCase(), c = by.get(key) ?? { key, name: componentName(o.component), line: "TR" as const, before: 0, now: 0, share: null };
    by.set(key, { ...c, [side]: c[side] + o.qty });
  }
  return [...by.values()].map((c) => ({ ...c, share: shareOf(c.before, c.now) })).sort((a, b) => Math.max(b.now, b.before) - Math.max(a.now, a.before));
}

/** A cell of the Daily Report on a day, with its line. */
export interface DeptDay { day: string; line: ProductLine | undefined; dept: string; component: string; units: number | null; pieces: number }
/** Each department's own days on both sides, and those with papers on too few days of one of them. What a department counts
 *  in pieces alone (its parts make no whole unit there) is a row of its own, named beside one in units. The MTR's figure
 *  (delivery) is no department's: it stands with what was handed over. */
export function deptsCompared(cells: readonly DeptDay[], sides: Sides, lines: readonly ProductLine[], works: Works): { rows: DeptCompared[]; left: DeptCompared[] } {
  const mine = cells.flatMap((c) => (c.line && lines.includes(c.line) && c.dept !== "Delivery" && works(c.day) && (inside(sides.now, c.day) || inside(sides.before, c.day)) ? [{ ...c, line: c.line, at: `${c.line}|${c.dept}` }] : []));
  const whole = new Set(mine.filter((c) => (c.units ?? 0) > 0).map((c) => `${c.at}|${c.component}`)), by = new Map<string, { line: ProductLine; dept: string; at: string; pieces: boolean; parts: Set<string>; days: Map<string, number> }>();
  for (const c of mine) {
    const pieces = !whole.has(`${c.at}|${c.component}`), n = pieces ? c.pieces : c.units ?? 0, key = `${c.at}${pieces ? "|pieces" : ""}`;
    // a day whose pieces made no whole unit has its paper all the same
    if (!c.units && !c.pieces) continue;
    const d = by.get(key) ?? { line: c.line, dept: c.dept, at: c.at, pieces, parts: new Set(), days: new Map() };
    d.parts.add(plural(componentName(c.component), 2)); d.days.set(c.day, (d.days.get(c.day) ?? 0) + n); by.set(key, d);
  }
  const rows = [...by].map(([key, d]): DeptCompared => {
    const side = (s: Span) => [...d.days].filter(([day]) => inside(s, day)).map(([, n]) => n), sum = (s: Span) => side(s).reduce((n, x) => n + x, 0), before = sum(sides.before), now = sum(sides.now);
    return { key, name: d.pieces && by.has(d.at) ? `${d.dept}, ${joined([...d.parts])}` : d.dept, line: d.line, before, now, share: shareOf(before, now), pieces: d.pieces, days: [side(sides.before).length, side(sides.now).length] };
  });
  const fair = (r: DeptCompared) => Math.min(...r.days) >= sides.days * COMPARE.papers && r.share !== null;
  return { rows: rows.filter(fair).sort((a, b) => b.share! - a.share! || PRODUCT_LINES.indexOf(a.line) - PRODUCT_LINES.indexOf(b.line)), left: rows.filter((r) => !fair(r)) };
}

/** What the MTR took; `now` and `before` name the sides: the months, or their days. */
export interface HandedCompare { sides: Sides; now: string; before: string; rows: Compared[]; /** The MTR's last whole day up to the one asked. */ to: string }
/** The transformers cannot be compared: the MTR does not reach back far enough, or has no whole day yet. */
export interface HandedShort { sides: null; /** Its first day; "" while it has none. */ first: string }
/** The departments; `sides` null while the papers do not reach back far enough. */
export interface DeptsCompare { sides: Sides | null; rows: DeptCompared[]; left: DeptCompared[]; /** The first day with papers. */ first: string }

const spanWords = (s: Span) => `${s.from.slice(0, 7) === s.to.slice(0, 7) ? Number(s.from.slice(8)) : formatDayShort(s.from)} to ${formatDayShort(s.to)}`;
export const sidesWords = (s: Sides) => `${spanWords(s.now)} beside ${spanWords(s.before)}, ${formatFigure(s.days)} working ${s.days === 1 ? "day" : "days"} each`;
export const deptWords = (r: Pick<DeptCompared, "name" | "line">) => `${r.name.toLowerCase()} of the ${LINE_WORD[r.line]}`;

/** The sides' names beside a figure: the months, or their first and last days. */
export const sideNames = (s: Sides): { now: string; before: string } => (s.month ? { now: monthTitle(s.now.from).split(" ")[0], before: monthTitle(s.before.from).split(" ")[0] } : { now: spanWords(s.now), before: spanWords(s.before) });
/** Whether more was handed over than before. */
export function handedTitle({ rows, sides, now, before }: Pick<HandedCompare, "rows" | "sides" | "now" | "before">): string {
  const than = sides.month ? before : `the ${sides.days} before`, who = sides.month ? now : `The last ${sides.days} working days`;
  if (!rows.length) return sides.month ? "Nothing was handed over in either month" : "Nothing was handed over on these days";
  const more = rows.filter((r) => r.now > r.before).length, less = rows.filter((r) => r.now < r.before).length;
  if (!less && !more) return `${who} handed over as much as ${than}`;
  if (!less || !more) return `${who} handed over ${less ? "less" : "more"} than ${than}`;
  return `${who} handed over more of ${more} of the ${rows.length} components than ${than}, and less of ${less}`;
}
/** Who made more and who fell, the largest of each named. */
export function deptTitle(rows: readonly DeptCompared[]): string {
  if (!rows.length) return "No department has papers on enough days to compare yet";
  const percent = (r: DeptCompared) => `${r.share! > 0 ? "+" : "−"}${formatFigure(Math.abs(Math.round(r.share! * 100)))}%`, first = rows[0], last = rows.at(-1)!;
  const up = Math.round(first.share! * 100) > 0 ? `${deptWords(first)} rose most, ${percent(first)}` : "", down = Math.round(last.share! * 100) < 0 ? `${deptWords(last)} fell most, ${percent(last)}` : "";
  const words = [up, down].filter(Boolean).join("; ");
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Every department made about as much as before";
}
/** The departments left out, with the days they have papers on. */
export const leftWords = (left: readonly DeptCompared[], days: number) => (left.length ? `Not compared, papers on fewer than ${Math.ceil(days * COMPARE.papers)} days of one side: ${joined(left.map((r) => `${LINE_NAME[r.line]} ${r.name.toLowerCase()} (${r.days[0]} and ${r.days[1]} of ${days})`))}.` : "");
