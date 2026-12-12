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

/** Each MO + component's sheets, by week. */
function sheetsOf(weekly: readonly WeeklyPlanLine[]) {
  const by = new Map<string, Map<number, SheetPart>>(), head = new Map<string, { mo: string; soi: string; bom: string }>();
  const first = new Map<string, number>(); // the first week an MO appears in (dated or balance)
  for (const r of weekly) {
    const w = r.week, mo = moKey(r.mo); if (!isNum(w) || mo === "") continue;
    if (!first.has(mo) || w < first.get(mo)!) first.set(mo, w);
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
  return { by, head, first };
}

/** The auto backlog lines of week `week`: per MO + component, what the earlier sheets dated (a balance in the first sheet
 *  an MO appears in counts as dated before it), capped at what the MO requires, less what it made (oldest first), less what
 *  the week's sheet carries of it (its balance, and its days beyond the MO's quantity not yet dated). `made(mo, c)` and
 *  `required(mo, c)` are the caller's (an MO the plan does not know: required null, nothing is added). */
export function weekBacklogOf(weekly: readonly WeeklyPlanLine[], week: number, made: (mo: string, c: string) => number, required: (mo: string, c: string) => number | null): WeekBacklogLine[] {
  const { by, head, first } = sheetsOf(weekly), out: WeekBacklogLine[] = [];
  for (const [k, sheets] of by) {
    const i = k.lastIndexOf("|"), mo = k.slice(0, i), c = k.slice(i + 1), req = required(mo, c);
    if (req === null || req <= 0) continue;
    let dueBefore = 0, from: number | null = null, due = 0;
    for (const w of [...sheets.keys()].sort((a, b) => a - b)) {
      if (w >= week) break;
      const s = sheets.get(w)!;
      if (w === first.get(mo)) dueBefore += s.bal;
      dueBefore += s.dated;
      if (s.dated > 0) { from = w; due = s.lastDay!; }
    }
    if (from === null) continue; // nothing dated before: a balance alone is the sheet's own
    dueBefore = Math.min(dueBefore, req);
    const now = sheets.get(week) ?? { dated: 0, bal: 0, lastDay: null };
    const replanned = now.dated - (Math.min(req, dueBefore + now.dated) - dueBefore); // its days beyond what is new
    const qty = Math.max(0, dueBefore - Math.max(0, made(mo, c))) - now.bal - replanned;
    if (qty > 0) out.push({ week, ...head.get(mo)!, component: c, qty, from, due });
  }
  return out.sort((a, b) => a.from - b.from || a.mo.localeCompare(b.mo) || WEEK_COMPONENTS.indexOf(a.component as never) - WEEK_COMPONENTS.indexOf(b.component as never));
}

/** The first week each MO appears in a weekly sheet (moKey -> week): a TR order's place in the queue (ADR 0047). */
export function firstWeekOf(weekly: readonly WeeklyPlanLine[]): Map<string, number> {
  return sheetsOf(weekly).first;
}
