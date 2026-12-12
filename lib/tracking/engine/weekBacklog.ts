// The week backlog (ADR 0049): what earlier weekly sheets dated for an MO's component and is still not made, beyond what
// the week's own sheet carries, is added to that week as a balance by itself (the planner forgot to carry it). Made fills
// the oldest weeks first. The one rule: the engine's delay (weeklyPlan.ts) and the Weekly view (engineWeekly.ts) read it.
import { isNum, num0, str } from "./values";
import { moKey, weeklyBalance } from "./inputs/text";
import { weeksInForce } from "./weeks";
import type { WeeklyPlanLine } from "./inputs/tables";

export const WEEK_COMPONENTS = ["CF", "TC", "TN", "CB"] as const;
export type WeekComponent = (typeof WEEK_COMPONENTS)[number];

/** One component of an MO the week's sheet does not carry: `qty` still owed from earlier sheets, `from` the last earlier
 *  week that dated it, `due` that week's last oven day of it (serial), `oldest` the oldest week still owed (made fills the
 *  oldest weeks first) and `oldestDay` its first oven day (serial). */
export interface WeekBacklogLine { week: number; mo: string; soi: string; bom: string; component: WeekComponent; qty: number; from: number; due: number; oldest: number; oldestDay: number }

/** What one sheet holds of an MO's component: the quantity it dates (oven days) and the balance it writes. */
interface SheetPart { dated: number; bal: number; lastDay: number | null }

interface Sheets {
  /** MO + component -> its sheets by week, oldest first (by first oven day: week numbers start again each year) */
  by: Map<string, [number, SheetPart][]>; head: Map<string, { mo: string; soi: string; bom: string }>;
  first: Map<string, number>; day: Map<number, number>;
}
const memo = new WeakMap<readonly WeeklyPlanLine[], Sheets>(); // one read of the weekly lines per engine run and view

/** Each MO + component's sheets; and each MO's first sheet (its first oven day). A sheet with no oven day has no place
 *  in time and is left out, as the week in force leaves it out. */
function sheetsOf(weekly: readonly WeeklyPlanLine[]): Sheets {
  const hit = memo.get(weekly); if (hit) return hit;
  const day = new Map(Object.entries(weeksInForce(weekly, null).first).map(([w, d]) => [+w, d])), by = new Map<string, Map<number, SheetPart>>(), head = new Map<string, { mo: string; soi: string; bom: string }>();
  const first = new Map<string, number>(); // the first oven day of the first sheet an MO appears in (dated or balance)
  for (const r of weekly) {
    const w = r.week, mo = moKey(r.mo); if (!isNum(w) || mo === "" || !day.has(w)) continue;
    if (!first.has(mo) || day.get(w)! < first.get(mo)!) first.set(mo, day.get(w)!);
    head.set(mo, { mo: str(r.mo), soi: str(r.soi), bom: str(r.bom) });
    const part = (c: string) => {
      const k = mo + "|" + c, m = by.get(k) ?? by.set(k, new Map()).get(k)!;
      return m.get(w) ?? m.set(w, { dated: 0, bal: 0, lastDay: null }).get(w)!;
    };
    const c = str(r.component).toUpperCase(), q = num0(r.qty);
    if (isNum(r.day)) {
      if (!(WEEK_COMPONENTS as readonly string[]).includes(c) || q <= 0) continue;
      const p = part(c); p.dated += q; if (p.lastDay === null || r.day > p.lastDay) p.lastDay = r.day;
    } else {
      for (const [cc, bq] of Object.entries(weeklyBalance(c, r.remark, q) ?? {})) if (bq > 0) part(cc).bal += bq;
    }
  }
  const sorted = new Map([...by].map(([k, m]) => [k, [...m].sort((x, y) => day.get(x[0])! - day.get(y[0])!)] as [string, [number, SheetPart][]]));
  const out = { by: sorted, head, first, day };
  memo.set(weekly, out);
  return out;
}

/** The auto backlog lines of week `week`: per MO + component, what the earlier sheets dated (a balance in the first sheet
 *  that lists the component counts as dated before it), capped at what the MO requires, less what it made (oldest first),
 *  less what the week's sheet carries of it (its balance, and its days beyond the MO's quantity not yet dated). A sheet's
 *  days are new quantity unless they pass the MO's quantity. `made(mo, c)` and `required(mo, c)` are the caller's, made
 *  as it is now (an MO the plan does not know: required null, nothing is added). */
export function weekBacklogOf(weekly: readonly WeeklyPlanLine[], week: number, made: (mo: string, c: WeekComponent) => number, required: (mo: string, c: WeekComponent) => number | null): WeekBacklogLine[] {
  const { by, head, day } = sheetsOf(weekly), out: WeekBacklogLine[] = [], start = day.get(week);
  if (start === undefined) return out;
  for (const [k, sheets] of by) {
    const i = k.lastIndexOf("|"), mo = k.slice(0, i), c = k.slice(i + 1) as WeekComponent;
    let dueBefore = 0, from: number | null = null, due = 0, firstSheet = true, now: SheetPart = { dated: 0, bal: 0, lastDay: null };
    const owedBy: [number, number][] = []; // each earlier week and what was owed through it
    for (const [w, s] of sheets) {
      if (w === week) now = s;
      if (day.get(w)! >= start) continue;
      if (firstSheet && s.bal > 0) { dueBefore += s.bal; from = w; due = day.get(w)! - 1; } // owed before that sheet began
      firstSheet = false;
      dueBefore += s.dated;
      if (s.dated > 0) { from = w; due = s.lastDay!; }
      owedBy.push([w, dueBefore]);
    }
    if (from === null) continue; // nothing owed before this week
    const req = required(mo, c); if (req === null || req <= 0) continue;
    dueBefore = Math.min(dueBefore, req);
    const replanned = Math.max(0, dueBefore + now.dated - req); // its days beyond the MO's quantity re-date what is owed
    const done = Math.max(0, made(mo, c)), qty = Math.max(0, dueBefore - done) - now.bal - replanned;
    const oldest = owedBy.find(([, o]) => o > done)?.[0] ?? from;
    if (qty > 0) out.push({ week, ...head.get(mo)!, component: c, qty, from, due, oldest, oldestDay: day.get(oldest)! });
  }
  return out.sort((a, b) => a.due - b.due || a.mo.localeCompare(b.mo) || WEEK_COMPONENTS.indexOf(a.component) - WEEK_COMPONENTS.indexOf(b.component));
}

/** The first oven day of the first weekly sheet each MO appears in (moKey -> serial): a TR order's place in the queue
 *  (ADR 0049). */
export function firstSheetDayOf(weekly: readonly WeeklyPlanLine[]): Map<string, number> {
  return sheetsOf(weekly).first;
}
