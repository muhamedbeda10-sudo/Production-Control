// A TR weekly plan checked before it goes in (brief phase 8): what it changes against the week as it is stored (orders
// added / removed, a component's target changed, oven days moved), its six daily targets and their sum, the oven days
// that fall on a day off, and each oven day's cutting due day. Pure: the server gives it the plans
// (lib/server/tracking.ts reviewWeeklyPlan); the card and the assistant's get_week_plan_check show it.
import type { ImportOrderRow, ImportScheduleRow } from "@/lib/domain/importPlan";
import { isOff } from "./engine/dates";
import { isoOf } from "@/lib/domain/dates";
import { screenLineOf } from "@/lib/domain/lines";

/** One component of one order (the plan's key, MO x item). */
export interface WeekKey { mo: string; item: string }

export interface WeekPlanDiff {
  added: (WeekKey & { qty: number })[];
  removed: (WeekKey & { qty: number })[];
  /** A component's weekly target changed. */
  qty: (WeekKey & { was: number; now: number })[];
  /** Same target, its oven days changed ("d0:2 d3:1" = 2 on the first oven day, 1 on the fourth). */
  moved: (WeekKey & { was: string; now: string })[];
  /** Nothing changes: bringing it in again is safe. */
  same: boolean;
}

type Plan = { orders: readonly ImportOrderRow[]; schedules: readonly ImportScheduleRow[] };

const key = (k: WeekKey) => `${k.mo}|${k.item}`;

/** The day cells of each MO x item, as "d<offset>:<qty>" in day order. */
function daysOf(p: Plan): Map<string, string> {
  const cells = new Map<string, Map<number, number>>();
  for (const s of p.schedules) {
    const m = cells.get(key(s)) ?? cells.set(key(s), new Map()).get(key(s))!;
    m.set(s.dayOffset, (m.get(s.dayOffset) ?? 0) + s.qty);
  }
  return new Map([...cells].map(([k, m]) => [k, [...m].sort(([a], [b]) => a - b).map(([d, q]) => `d${d}:${q}`).join(" ")]));
}

/** What `after` changes against the week as stored (`before`; null = a new week). */
export function weekPlanDiff(before: Plan | null, after: Plan): WeekPlanDiff {
  const was = new Map((before?.orders ?? []).map((o) => [key(o), o])), now = new Map(after.orders.map((o) => [key(o), o]));
  const wasDays = before ? daysOf(before) : new Map<string, string>(), nowDays = daysOf(after);
  const d: WeekPlanDiff = { added: [], removed: [], qty: [], moved: [], same: false };
  for (const [k, o] of now) {
    const p = was.get(k);
    if (!p) d.added.push({ mo: o.mo, item: o.item, qty: o.targetQty });
    else if (p.targetQty !== o.targetQty) d.qty.push({ mo: o.mo, item: o.item, was: p.targetQty, now: o.targetQty });
    else if ((wasDays.get(k) ?? "") !== (nowDays.get(k) ?? "")) d.moved.push({ mo: o.mo, item: o.item, was: wasDays.get(k) ?? "", now: nowDays.get(k) ?? "" });
  }
  for (const [k, o] of was) if (!now.has(k)) d.removed.push({ mo: o.mo, item: o.item, qty: o.targetQty });
  d.same = !d.added.length && !d.removed.length && !d.qty.length && !d.moved.length;
  return d;
}

/** The cutting lead before an oven day, in calendar days (the planner's `lead_days`, D067). */
export const CUT_LEAD_DAYS = 4;

/** The day cutting must finish an oven day's pieces: the oven day less the lead, moved back while it is a day off (the
 *  planner's `tracker_due.cut_due`: a Friday becomes Thursday; here every day off of the settings' week). */
export function cutDueOf(oven: number, offDays: unknown, lead = CUT_LEAD_DAYS): number {
  let d = oven - lead;
  for (let i = 0; i < 7 && isOff(d, offDays); i++) d--;
  return d;
}

export interface WeekPlanDay {
  /** 0 = the plan's first oven day. */
  offset: number;
  day: string; // YYYY-MM-DD
  /** Component targets on that oven day (CF + TC + TN + CB). */
  qty: number;
  /** The day is a day off in the settings: a target there has no working day. */
  off: boolean;
  cutDue: string; // YYYY-MM-DD
  /** Its cutting due day is before today: the pieces are late before the week starts. */
  cutLate: boolean;
}

export interface WeekPlanCheck {
  /** Component rows (MO x item), distinct MOs, component targets of the week (the six days' sum). */
  rows: number;
  mos: number;
  total: number;
  days: WeekPlanDay[];
  /** Components with a weekly target and no oven day (a balance row only: what it still owes, read from its remark). */
  undated: number;
}

/** The plan's daily targets and their sum, its days off and cutting due days. `firstDay` = the serial of its first oven
 *  day; `today` the factory's day (serial). */
export function weekPlanCheck(p: Plan, firstDay: number, offDays: unknown, today: number): WeekPlanCheck {
  const byDay = new Map<number, number>();
  for (const s of p.schedules) byDay.set(s.dayOffset, (byDay.get(s.dayOffset) ?? 0) + s.qty);
  const days = [...byDay].sort(([a], [b]) => a - b).map(([offset, qty]) => {
    const oven = firstDay + offset, cut = cutDueOf(oven, offDays);
    return { offset, day: isoOf(oven), qty, off: isOff(oven, offDays), cutDue: isoOf(cut), cutLate: cut < today };
  });
  const dated = new Set(p.schedules.map(key));
  return {
    rows: p.orders.length, mos: new Set(p.orders.map((o) => o.mo)).size, total: days.reduce((s, d) => s + d.qty, 0), days,
    undated: p.orders.filter((o) => !dated.has(key(o))).length,
  };
}

/** TR orders that turn Delayed or at risk with the plan, and those that stop being so. */
export interface WeekPlanRisk {
  delayed: { now: string[]; cleared: string[] };
  atRisk: { now: string[]; cleared: string[] };
}

type RiskOrder = { tab: string; mo: string; status: string; atRisk: boolean };

/** The TR orders whose Delayed / at risk changes from `before` to `after` (the engine's orders as of today). */
export function weekPlanRisk(before: readonly RiskOrder[], after: readonly RiskOrder[]): WeekPlanRisk {
  const tr = (os: readonly RiskOrder[], f: (o: RiskOrder) => boolean) => new Set(os.filter((o) => screenLineOf(o.tab) === "TR" && f(o)).map((o) => o.mo));
  const turn = (f: (o: RiskOrder) => boolean) => {
    const a = tr(before, f), b = tr(after, f);
    return { now: [...b].filter((m) => !a.has(m)).sort(), cleared: [...a].filter((m) => !b.has(m)).sort() };
  };
  return { delayed: turn((o) => o.status === "Delayed"), atRisk: turn((o) => o.atRisk) };
}

/** A weekly plan's review before it goes in: the server's answer (lib/server/tracking.ts reviewWeeklyPlan). */
export interface WeeklyPlanReview {
  diff: WeekPlanDiff;
  /** Rows of the week the sheet wrote (no plan of the app's to compare with): replaced whole. */
  sheetRows: number;
  check: WeekPlanCheck;
  risk: WeekPlanRisk;
}



