// What the planner (Planning, the cutting-plan app beside this one) reads
// from this app instead of its own uploads — one source for each:
//   • the week's plan: the WEEK-nn workbook imported here (Import plans →
//     Plan, PlanOrder, PlanSchedule) — the planner's demand and due dates;
//     each MO's line, kVA, rating and quantity are the Plan Tracker's (the
//     engine's plan rows: the old order registry is empty since 09-12);
//   • the backlog the engine adds to the week (ADR 0049: what earlier sheets dated, is not cut and the sheet forgot to
//     carry): written into the row's remark as balances, one per week owed, so the planner plans each like a balance
//     the sheet wrote, oldest week first (ADR 0052);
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
    /** what the engine adds (ADR 0049 / 0052), one entry per week owed, oldest first; already in `remark` */
    added?: (ItemQty & { fromWeek: number })[];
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
/** A backlog line the engine adds to the week (lib/tracking/engine/weekBacklog.ts): `fromWeek` = the oldest week still
 *  owed, `due` = a day of that week (serial) to order the weeks across a year end. */
export interface FeedAddedIn {
  mo: string;
  bom: string;
  soi: string;
  item: string;
  qty: number;
  fromWeek: number;
  due: number;
}
export interface FeedScheduleIn {
  mo: string;
  item: string;
  ovenISO: string;
  qty: number;
}

const zero = (): ItemQty => ({ CF: 0, TC: 0, TN: 0, CB: 0 });
/** One MO however it is spelt (trimmed, upper case): how the feed meets the sheet's and the import's spellings. */
export const moKeyOf = (mo: string) => mo.trim().toUpperCase();
export const isFeedItem = (s: string): s is FeedItem => (FEED_ITEMS as readonly string[]).includes(s);

/** The week a balance remark names ("BALANCE W48", "balance from week 47"). */
export function balanceWeek(remark: string | null | undefined): number | null {
  const m = /\bW(?:EEK)?\s*[-#]?\s*(\d{1,2})\b/i.exec(remark ?? "");
  return m ? Number(m[1]) : null;
}

/** A balance as the sheet writes it and the planner reads it (parse_balances, D069): '2 CF, 5 TN BLNC FRM WEEK-47'. */
export function balancePhrase(b: ItemQty & { fromWeek: number }): string {
  return `${FEED_ITEMS.filter((it) => b[it] > 0).map((it) => `${b[it]} ${it}`).join(", ")} BLNC FRM WEEK-${String(b.fromWeek).padStart(2, "0")}`;
}

/** The weekly plan as the planner takes it: one row per MO, each oven day's
 *  CF/TC/TN/CB, and the balance carried in — the planner's own figure from
 *  the remark when given, else what the week targets beyond its days — and
 *  what the engine adds, as balance phrases in the remark (an MO the sheet
 *  left out gets a row of its own). */
export function weeklyPlanFeed(
  plan: { planNo: number; startISO: string },
  orders: readonly FeedOrderIn[],
  schedules: readonly FeedScheduleIn[],
  info: ReadonlyMap<string, { kva: string | null; rating: string | null; planQty: number }>,
  added: readonly FeedAddedIn[] = [],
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
  // the engine's lines join their MO's row (the sheet's and the import's spellings of an MO meet), per week owed
  type Owed = { q: ItemQty & { fromWeek: number }; due: number };
  const bySpelling = new Map([...byMo.values()].map((r) => [moKeyOf(r.mo), r]));
  const owed = new Map<WeeklyPlanFeed["rows"][number], Map<number, Owed>>();
  for (const a of added) {
    if (!isFeedItem(a.item) || a.qty <= 0) continue;
    const k = moKeyOf(a.mo);
    let r = bySpelling.get(k);
    if (!r) bySpelling.set(k, (r = rowOf({ mo: a.mo, bom: a.bom, soi: a.soi || null })));
    let weeks = owed.get(r);
    if (!weeks) owed.set(r, (weeks = new Map()));
    let w = weeks.get(a.fromWeek);
    if (!w) weeks.set(a.fromWeek, (w = { q: { ...zero(), fromWeek: a.fromWeek }, due: a.due }));
    w.q[a.item] += a.qty;
    w.due = Math.min(w.due, a.due);
  }
  const rows = [...byMo.values()].map((r) => {
    const adds = [...(owed.get(r)?.values() ?? [])].sort((a, b) => a.due - b.due).map((w) => w.q);
    const sheetRemark = [...r.remarks].join(" · ");
    const remark = [sheetRemark, ...adds.map(balancePhrase)].filter(Boolean).join(" · ");
    const bal = zero();
    // per item: the planner's own figure where it gave one, else the week's target beyond its days
    for (const it of FEED_ITEMS) bal[it] = r.hasGiven.has(it) ? r.given[it] : Math.max(0, r.target[it] - r.grid[it]);
    const any = FEED_ITEMS.some((it) => bal[it] > 0);
    return { model: r.model, so: r.so, mo: r.mo, kva: r.kva, kv: r.kv, total: r.total, days: r.days, balance: any ? { ...bal, fromWeek: balanceWeek(sheetRemark) } : null, ...(adds.length ? { added: adds } : {}), remark };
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
  const lvMos = new Set((tracker?.lv ?? []).map((r) => moKeyOf(r.mo)));
  const tr = new Map<string, { kva: string | null; rating: string | null; planQty: number }>();
  for (const r of tracker?.tr ?? []) {
    const k = moKeyOf(r.mo), was = tr.get(k);
    if (!was || (!was.kva && r.kva)) tr.set(k, { kva: r.kva, rating: r.rating, planQty: Math.max(was?.planQty ?? 0, r.required) });
    else was.planQty = Math.max(was.planQty, r.required);
  }
  const lv = new Set<string>(), info = new Map<string, { kva: string | null; rating: string | null; planQty: number }>();
  for (const mo of mos) {
    if (lvMos.has(moKeyOf(mo)) && !tr.has(moKeyOf(mo))) lv.add(mo);
    const i = tr.get(moKeyOf(mo));
    if (i) info.set(mo, i);
  }
  return { lv, info };
}
