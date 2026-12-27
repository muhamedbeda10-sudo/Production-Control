// Better or worse than before (#1348; R034, docs/system.md): what was handed over this month beside the month before, and
// what each department made beside what it made before, on the same number of the plant's working days on both sides. Only
// what compares fairly is compared: a department with papers on fewer than 8 days of either side is named and left out. The
// figures are the Daily Report's cells and the MTR's own count; nothing is worked out again. Pure.
import { componentName } from "@/lib/domain/componentName";
import { addDaysISO, shiftMonthISO } from "@/lib/domain/dateSlicer";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, LINE_WORD, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { joined } from "./workRules";

/** The working days beside each other while the papers do not reach back a whole month, and the least a department has papers on. */
export const COMPARE = { days: 10, papers: 8 } as const;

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
/** The departments' sides: month beside month once the papers hold the whole month before and the month is old enough to
 *  compare, else the last working days; null while the papers do not reach back that far. */
export function deptSides(day: string, first: string, works: Works): Sides | null {
  const month = monthSides(day, works);
  if (month && month.days >= COMPARE.papers && first <= month.before.from) return month;
  const last = lastSides(day, works);
  // before `first` the papers were not kept here: those days are unknown, not days without work
  return first <= last.before.from ? last : null;
}

export interface Compared { key: string; name: string; line: ProductLine; before: number; now: number; /** Of what it was; null = nothing before. */ share: number | null }
export interface DeptCompared extends Compared { /** Counted in pieces: its parts make no whole unit at the station. */ pieces: boolean; /** Days with papers on each side. */ days: [before: number, now: number] }
const shareOf = (before: number, now: number) => (before > 0 ? (now - before) / before : null);
const inside = (s: Span, day: string) => day >= s.from && day <= s.to;

/** The transformers' components handed over on each side, the largest first. */
export function handedOver(out: readonly { day: string; component: string; qty: number }[], sides: Sides): Compared[] {
  const by = new Map<string, Compared>();
  for (const o of out) {
    const side = inside(sides.now, o.day) ? "now" : inside(sides.before, o.day) ? "before" : null;
    if (!side) continue;
    const key = o.component.toLowerCase(), c = by.get(key) ?? { key, name: componentName(o.component), line: "TR" as const, before: 0, now: 0, share: null };
    by.set(key, { ...c, [side]: c[side] + o.qty });
  }
  return [...by.values()].map((c) => ({ ...c, share: shareOf(c.before, c.now) })).sort((a, b) => Math.max(b.now, b.before) - Math.max(a.now, a.before));
}

/** A cell of the Daily Report on a day, with its line. */
export interface DeptDay { day: string; line: ProductLine | undefined; dept: string; units: number | null; pieces: number }
/** Each department's own days on both sides, and those with papers on too few days of one of them. The MTR's figure
 *  (delivery) is no department's: it stands with what was handed over. */
export function deptsCompared(cells: readonly DeptDay[], sides: Sides, lines: readonly ProductLine[]): { rows: DeptCompared[]; left: DeptCompared[] } {
  const by = new Map<string, { line: ProductLine; name: string; days: Map<string, { units: number | null; pieces: number }> }>();
  for (const c of cells) {
    const { line } = c;
    if (!line || !lines.includes(line) || c.dept === "Delivery" || !(inside(sides.now, c.day) || inside(sides.before, c.day))) continue;
    const key = `${line}|${c.dept}`, d = by.get(key) ?? { line, name: c.dept, days: new Map() }, was = d.days.get(c.day) ?? { units: null, pieces: 0 };
    d.days.set(c.day, { units: c.units === null ? was.units : (was.units ?? 0) + c.units, pieces: was.pieces + c.pieces });
    by.set(key, d);
  }
  const rows = [...by].map(([key, d]): DeptCompared => {
    const all = [...d.days], pieces = all.every(([, x]) => x.units === null), side = (s: Span) => all.filter(([day]) => inside(s, day)).map(([, x]) => x);
    const sum = (s: Span) => side(s).reduce((n, x) => n + (pieces ? x.pieces : x.units ?? 0), 0), papers = (s: Span) => side(s).filter((x) => (x.units ?? 0) > 0 || x.pieces > 0).length;
    const before = sum(sides.before), now = sum(sides.now);
    return { key, name: d.name, line: d.line, before, now, share: shareOf(before, now), pieces, days: [papers(sides.before), papers(sides.now)] };
  }).filter((r) => r.days[0] + r.days[1] > 0);
  const fair = (r: DeptCompared) => Math.min(...r.days) >= COMPARE.papers && r.share !== null;
  return { rows: rows.filter(fair).sort((a, b) => b.share! - a.share! || PRODUCT_LINES.indexOf(a.line) - PRODUCT_LINES.indexOf(b.line)), left: rows.filter((r) => !fair(r)) };
}

/** What the MTR took, month beside month. */
export interface HandedCompare { sides: Sides; now: string; before: string; rows: Compared[]; /** The MTR's last day up to the one asked. */ to: string }
/** The departments; `sides` null while the papers do not reach back far enough. */
export interface DeptsCompare { sides: Sides | null; rows: DeptCompared[]; left: DeptCompared[]; /** The first day with papers. */ first: string }

const spanWords = (s: Span) => `${s.from.slice(0, 7) === s.to.slice(0, 7) ? Number(s.from.slice(8)) : formatDayShort(s.from)} to ${formatDayShort(s.to)}`;
export const sidesWords = (s: Sides) => `${spanWords(s.now)} beside ${spanWords(s.before)}, ${formatFigure(s.days)} working ${s.days === 1 ? "day" : "days"} each`;
export const deptWords = (r: Pick<DeptCompared, "name" | "line">) => `${r.name.toLowerCase()} of the ${LINE_WORD[r.line]}`;

/** Whether more was handed over than in the month before. */
export function handedTitle(rows: readonly Compared[], now: string, before: string): string {
  if (!rows.length) return "Nothing was handed over in either month";
  const more = rows.filter((r) => r.now > r.before).length, less = rows.filter((r) => r.now < r.before).length;
  if (!less && !more) return `${now} hands over as much as ${before}`;
  if (!less) return `${now} hands over more than ${before}`;
  if (!more) return `${now} hands over less than ${before}`;
  return `${now} hands over more of ${more} of the ${rows.length} components than ${before}, and less of ${less}`;
}
/** Who made more and who fell, the largest of each named. */
export function deptTitle(rows: readonly DeptCompared[]): string {
  if (!rows.length) return "No department has papers on enough days to compare yet";
  const percent = (r: DeptCompared) => `${r.share! > 0 ? "+" : "−"}${formatFigure(Math.abs(Math.round(r.share! * 100)))}%`, first = rows[0], last = rows.at(-1)!;
  const up = first.share! > 0 ? `${deptWords(first)} rose most, ${percent(first)}` : "", down = last.share! < 0 ? `${deptWords(last)} fell most, ${percent(last)}` : "";
  const words = [up, down].filter(Boolean).join("; ");
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Every department made as much as before";
}
/** The departments left out, with the days they have papers on. */
export const leftWords = (left: readonly DeptCompared[], days: number) => (left.length ? `Not compared, papers on fewer than ${COMPARE.papers} days of one side: ${joined(left.map((r) => `${LINE_NAME[r.line]} ${r.name.toLowerCase()} (${r.days[0]} and ${r.days[1]} of ${days})`))}.` : "");
