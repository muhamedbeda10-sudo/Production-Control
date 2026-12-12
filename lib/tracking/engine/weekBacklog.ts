// The week backlog (ADR 0047): what earlier weekly sheets dated for an MO's component and is still not made, beyond what
// the week's own sheet carries, is added to that week as a balance by itself (the planner forgot to carry it). Made fills
// the oldest weeks first. The one rule: the engine's delay (weeklyPlan.ts) and the Weekly view (engineWeekly.ts) read it.
import { isNum, num0, str } from "./values";
import { moKey, weeklyBalance } from "./inputs/text";
import type { WeeklyPlanLine } from "./inputs/tables";

export const WEEK_COMPONENTS = ["CF", "TC", "TN", "CB"] as const;

/** One component of an MO the week's sheet does not carry: `qty` still owed from earlier sheets, `from` the last earlier
 *  week that dated it, `due` that week's last oven day of it (serial). */
export interface WeekBacklogLine { week: number; mo: string; soi: string; bom: string; component: string; qty: number; from: number; due: number }

/** What one sheet holds of an MO's component: the quantity it dates (oven days) and the balance it writes. */
interface SheetPart { dated: number; bal: number; lastDay: number | null }

/** Each week's first oven day: a sheet's place in time (week numbers start again each year). A sheet with no oven day
 *  has none and is left out, as the week in force leaves it out. */
function sheetDays(weekly: readonly WeeklyPlanLine[]): Map<number, number> {
  const first = new Map<number, number>();
  for (const r of weekly) if (isNum(r.week) && isNum(r.day) && (!first.has(r.week) || r.day < first.get(r.week)!)) first.set(r.week, r.day);
  return first;
}

/** Each MO + component's sheets, by week, oldest first; and each MO's first sheet (its first oven day). */
function sheetsOf(weekly: readonly WeeklyPlanLine[]) {
  const day = sheetDays(weekly), by = new Map<string, Map<number, SheetPart>>(), head = new Map<string, { mo: string; soi: string; bom: string }>();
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
  return { by, head, first, day };
}

/** The auto backlog lines of week `week`: per MO + component, what the earlier sheets dated (a balance in the first sheet
 *  that lists the component counts as dated before it), capped at what the MO requires, less what it made (oldest first),
 *  less what the week's sheet carries of it (its balance, and its days beyond the MO's quantity not yet dated). A sheet's
 *  days are new quantity unless they pass the MO's quantity. `made(mo, c)` and `required(mo, c)` are the caller's, made
 *  as it is now (an MO the plan does not know: required null, nothing is added). */
export function weekBacklogOf(weekly: readonly WeeklyPlanLine[], week: number, made: (mo: string, c: string) => number, required: (mo: string, c: string) => number | null): WeekBacklogLine[] {
  const { by, head, day } = sheetsOf(weekly), out: WeekBacklogLine[] = [], start = day.get(week);
  if (start === undefined) return out;
  for (const [k, sheets] of by) {
    const i = k.lastIndexOf("|"), mo = k.slice(0, i), c = k.slice(i + 1), req = required(mo, c);
    if (req === null || req <= 0) continue;
    let dueBefore = 0, from: number | null = null, due = 0, firstSheet = true;
    for (const w of [...sheets.keys()].sort((a, b) => day.get(a)! - day.get(b)!)) {
      if (day.get(w)! >= start) break;
      const s = sheets.get(w)!;
      if (firstSheet && s.bal > 0) { dueBefore += s.bal; from = w; due = day.get(w)! - 1; } // owed before that sheet began
      firstSheet = false;
      dueBefore += s.dated;
      if (s.dated > 0) { from = w; due = s.lastDay!; }
    }
    if (from === null) continue; // nothing owed before this week
    dueBefore = Math.min(dueBefore, req);
    const now = sheets.get(week) ?? { dated: 0, bal: 0, lastDay: null };
    const replanned = now.dated - (Math.min(req, dueBefore + now.dated) - dueBefore); // its days beyond what is new
    const qty = Math.max(0, dueBefore - Math.max(0, made(mo, c))) - now.bal - replanned;
    if (qty > 0) out.push({ week, ...head.get(mo)!, component: c, qty, from, due });
  }
  return out.sort((a, b) => a.due - b.due || a.mo.localeCompare(b.mo) || WEEK_COMPONENTS.indexOf(a.component as never) - WEEK_COMPONENTS.indexOf(b.component as never));
}

/** The first oven day of the first weekly sheet each MO appears in (moKey -> serial): a TR order's place in the queue
 *  (ADR 0047). */
export function firstSheetDayOf(weekly: readonly WeeklyPlanLine[]): Map<string, number> {
  return sheetsOf(weekly).first;
}
