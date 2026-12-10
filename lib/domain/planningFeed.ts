// What the planner (Planning, the cutting-plan app beside this one) reads
// from this app instead of its own uploads — one source for each:
//   • the week's plan: the WEEK-nn workbook imported here (Import plans →
//     Plan, PlanOrder, PlanSchedule) — the planner's demand and due dates;
//     each MO's line, kVA, rating and quantity are the Plan Tracker's (the
//     engine's plan rows: the old order registry is empty since 09-12);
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

/** Each MO's line, kVA, rating and quantity as the Plan Tracker shows them (the engine's plan rows), for the MOs a
 *  weekly plan names: `lv` = the MOs on the panels / meter boxes side (the planner cuts transformers only); `info` keyed
 *  by the plan's own spelling of the MO. A transformer MO on several plan rows takes the first with a kVA, and the
 *  largest quantity. */
export function feedInfoFromTracker(
  mos: Iterable<string>,
  tracker: { tr: readonly { mo: string; kva: string | null; rating: string | null; required: number }[]; lv: readonly { mo: string }[] } | null,
): { lv: Set<string>; info: Map<string, { kva: string | null; rating: string | null; planQty: number }> } {
  const key = (mo: string) => mo.trim().toUpperCase();
  const lvMos = new Set((tracker?.lv ?? []).map((r) => key(r.mo)));
  const tr = new Map<string, { kva: string | null; rating: string | null; planQty: number }>();
  for (const r of tracker?.tr ?? []) {
    const k = key(r.mo), was = tr.get(k);
    if (!was || (!was.kva && r.kva)) tr.set(k, { kva: r.kva, rating: r.rating, planQty: Math.max(was?.planQty ?? 0, r.required) });
    else was.planQty = Math.max(was.planQty, r.required);
  }
  const lv = new Set<string>(), info = new Map<string, { kva: string | null; rating: string | null; planQty: number }>();
  for (const mo of mos) {
    if (lvMos.has(key(mo)) && !tr.has(key(mo))) lv.add(mo);
    const i = tr.get(key(mo));
    if (i) info.set(mo, i);
  }
  return { lv, info };
}
