// What the planner (Planning, the cutting-plan app beside this one) reads
// from this app instead of its own uploads — one source for each:
//   • the week's plan: the WEEK-nn workbook imported here (Import plans →
//     Plan, PlanOrder, PlanSchedule) — the planner's demand and due dates;
//   • the machines: Plant setup (app/api/planning/machines).
// Pure: the weekly plan's rows shaped as the planner takes them.

export const FEED_ITEMS = ["CF", "TC", "TN", "CB"] as const;
export type FeedItem = (typeof FEED_ITEMS)[number];
type ItemQty = Record<FeedItem, number>;

export interface WeeklyPlanFeed {
  week: number;
  start: string; // ISO — the plan's day 0
  end: string; // ISO — its last oven day
  ovenDays: string[];
  rows: {
    model: string;
    so: string;
    mo: string;
    kva: string;
    kv: string;
    total: number;
    days: Record<string, ItemQty>;
    balance: (ItemQty & { fromWeek: number | null }) | null;
    remark: string;
  }[];
}

export interface FeedOrderIn {
  bom: string;
  soi: string | null;
  mo: string;
  item: string;
  requiredQty: number;
  plannerBalance: number | null;
  targetQty: number;
  remark: string | null;
}
export interface FeedScheduleIn {
  mo: string;
  item: string;
  ovenISO: string;
  qty: number;
}

const zero = (): ItemQty => ({ CF: 0, TC: 0, TN: 0, CB: 0 });
const isFeedItem = (s: string): s is FeedItem => (FEED_ITEMS as readonly string[]).includes(s);

/** The week a balance remark names ("BALANCE W48", "balance from week 47"). */
export function balanceWeek(remark: string | null | undefined): number | null {
  const m = /\bW(?:EEK)?\s*[-#]?\s*(\d{1,2})\b/i.exec(remark ?? "");
  return m ? Number(m[1]) : null;
}

/** The weekly plan as the planner takes it: one row per MO, each oven day's
 *  CF/TC/TN/CB, and the balance carried in — the planner's own figure from
 *  the remark when given, else what the week targets beyond its days. */
export function weeklyPlanFeed(
  plan: { planNo: number; startISO: string },
  orders: readonly FeedOrderIn[],
  schedules: readonly FeedScheduleIn[],
  info: ReadonlyMap<string, { kva: string | null; rating: string | null; planQty: number }>,
): WeeklyPlanFeed {
  const ovenDays = [...new Set(schedules.filter((s) => s.qty > 0).map((s) => s.ovenISO))].sort();
  const byMo = new Map<string, WeeklyPlanFeed["rows"][number] & { grid: ItemQty; target: ItemQty; given: ItemQty; hasGiven: Set<FeedItem>; remarks: Set<string> }>();
  const rowOf = (o: { mo: string; bom: string; soi: string | null }) => {
    let r = byMo.get(o.mo);
    if (!r) {
      const i = info.get(o.mo);
      r = {
        model: o.bom, so: o.soi ?? "", mo: o.mo, kva: i?.kva ?? "", kv: i?.rating ?? "", total: i?.planQty ?? 0,
        days: {}, balance: null, remark: "", grid: zero(), target: zero(), given: zero(), hasGiven: new Set(), remarks: new Set(),
      };
      byMo.set(o.mo, r);
    }
    return r;
  };
  for (const o of orders) {
    const r = rowOf(o);
    if (!isFeedItem(o.item)) continue;
    r.target[o.item] += o.targetQty;
    r.total = Math.max(r.total, o.requiredQty);
    if (o.plannerBalance !== null) {
      r.given[o.item] += o.plannerBalance;
      r.hasGiven.add(o.item);
    }
    if (o.remark?.trim()) r.remarks.add(o.remark.trim());
  }
  for (const s of schedules) {
    const r = byMo.get(s.mo);
    if (!r || !isFeedItem(s.item) || s.qty <= 0) continue;
    const d = (r.days[s.ovenISO] ??= zero());
    d[s.item] += s.qty;
    r.grid[s.item] += s.qty;
  }
  const rows = [...byMo.values()].map((r) => {
    const remark = [...r.remarks].join(" · ");
    const bal = zero();
    // per item: the planner's own figure where it gave one, else the week's target beyond its days
    for (const it of FEED_ITEMS) bal[it] = r.hasGiven.has(it) ? r.given[it] : Math.max(0, r.target[it] - r.grid[it]);
    const any = FEED_ITEMS.some((it) => bal[it] > 0);
    return { model: r.model, so: r.so, mo: r.mo, kva: r.kva, kv: r.kv, total: r.total, days: r.days, balance: any ? { ...bal, fromWeek: balanceWeek(remark) } : null, remark };
  });
  rows.sort((a, b) => a.model.localeCompare(b.model) || a.mo.localeCompare(b.mo));
  return { week: plan.planNo, start: plan.startISO, end: ovenDays[ovenDays.length - 1] ?? plan.startISO, ovenDays, rows };
}
