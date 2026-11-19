import "server-only";
import { prisma } from "@/lib/db";
import { loadMasterOrders } from "./loads";
import { closeoutClosedOf } from "./closeoutClosings";
import { isCloseoutExactOrder } from "@/lib/domain/trackerCloseout";
import { ITEMS, isPaintExempt, ospOf, parseExcludedItems, type Item } from "@/lib/domain/constants";
import { currentMonthLabel, dayNumber, factoryToday, toISODate } from "@/lib/domain/dates";
import { formatDate } from "@/lib/domain/format";
import { owedAcrossDays, promiseCeiling, promiseStart } from "@/lib/domain/planPromises";
import { currentPlanNo } from "@/lib/domain/findPlan";
import { projectMonthMos, type WeeklyAhead, type WeeklyMonth, type WeeklyPlanCell, type WeeklyPlanDay, type WeeklyPlanMoRow, type WeeklyPlanRow, type WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";

// Plan Tracker on a WEEKLY plan, grouped BY DELIVERY DAY.
//
// A weekly plan is a list of dated promises. The date is the DELIVERY date —
// by then the whole thing should be finished — so the only useful question is
// "how far has each department got with what this day owes?". Everything here
// serves that one question:
//
//   • Rows are PROJECTS (BOM). Manufacturing orders are an accounting detail
//     the floor doesn't read at, so a BOM's MOs are summed into one row.
//   • A day shows ONLY the components it actually asks for. If a project owes
//     10 top covers that day, that is the row — its other components are not
//     this day's business and would only be noise.
//   • Figures are CAPPED at what the day asks for. Progress counts every piece
//     ever logged for those orders (work done early still counts), but the
//     number shown never exceeds the requirement: 10 owed with 25 made reads
//     10/10, not 25. So a cell is always "how much of this day's promise is
//     covered", and the percentage tops out at 100.
//   • An order promised over SEVERAL WEEKLY PLANS is promised one piece after
//     another, the oldest plan first (promiseStart): what a stage has made
//     fills the earlier plans' promises before it counts here, whatever day it
//     was logged on — so a piece never reads done in two plans, and nothing
//     reads "ahead" while an earlier week still waits. A plan that asks AGAIN
//     for pieces an earlier plan already asked for (the order's quantity says
//     so) reads those same pieces: it can always reach 100%.
//   • When ONE order is promised across SEVERAL days, its output WATERFALLS:
//     the earliest day's promise fills first and only the overflow reaches the
//     next day. 11 welded against 15-then-13 promises reads 11 and 0 — never
//     11 and 11, which would count the same pieces twice.
//   • A promise the ORDER disowns stays on the sheet but out of the maths: a
//     component marked N/A on the order (excludedItems) still shows with its
//     scheduled qty, flagged "not manufactured", and counts in NO total or
//     percentage. Outsourced (OSP) pieces DO count as covered — they arrive
//     without our departments working — and the cell says how many were OSP.
//   • A promise the sheet asks for TWICE is asked for once. The order's own
//     quantity is the ceiling: if an order needs 2 core boxes and the sheet
//     schedules 2 on Monday and 2 again on Wednesday, only the first 2 are
//     owed. The repeat still shows — struck through, flagged "already promised"
//     — but it is not work, so it can never sit there reading 0% forever on an
//     order that is finished and closed.
//   • Output logged WITHOUT an order number still counts. The Daily Logs form
//     records against the PROJECT (there is no MO field), and older log files
//     have no MO column at all, so a lot of real output carries bom + item and
//     nothing else. Reading progress by MO alone made that work invisible and
//     showed finished promises as untouched. Those pieces are pooled per
//     project+component and fill whatever the order-tagged figures left short,
//     earliest promise first — each ledger row is read once, never twice.

// the shapes live with the screen's reading of them (lib/domain/weeklyPlanView.ts)
export type { WeeklyPlanCell, WeeklyPlanRow, WeeklyPlanDay, WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";

/** One weekly plan laid out by delivery day, each project carrying how much of
 *  that day's promise each department has covered. `planNo` defaults to the
 *  plan of the week today falls in (currentPlanNo), so the page opens on the
 *  current week with nothing to pick — next week's plan, imported early, is
 *  picked from the list until its own week begins. */
export async function getWeeklyPlanTracker(planNo?: number | null, { closeout = false }: { closeout?: boolean } = {}): Promise<WeeklyPlanTracker> {
  const plans = await prisma.plan.findMany({
    where: { planNo: { gt: 0 } }, // planNo 0 is the synthetic setup-balances bucket
    orderBy: { planNo: "desc" },
    select: { planNo: true, startDate: true },
  });
  const planNos = plans.map((p) => p.planNo);
  // an unknown or missing ?plan= falls back to this week's plan rather than 404ing
  const current = currentPlanNo(plans, factoryToday());
  const active = planNo && planNos.includes(planNo) ? planNo : current;
  if (active === null) return { planNo: null, planNos, currentPlanNo: current, days: [], req: 0, covered: 0 };

  const [schedules, orders] = await Promise.all([
    prisma.planSchedule.findMany({
      where: { planNo: active },
      select: { bom: true, mo: true, soi: true, description: true, item: true, ovenDate: true, qty: true },
    }),
    loadMasterOrders(),
  ]);
  // every entry ever logged for THIS plan's orders and projects — work done
  // ahead of the delivery date still counts, whatever week it was logged in.
  // Rows with no MO are kept for the plan's projects: they are the Daily Logs
  // entries, read at project level below. Nothing else on the ledger is ever
  // looked up here, so the ledger is read for these keys and no further.
  const planMos = [...new Set(schedules.map((s) => s.mo).filter(Boolean))];
  const planBoms = [...new Set(schedules.map((s) => s.bom).filter(Boolean))];
  const orderOf = new Map(orders.map((o) => [o.mo, o]));
  // the monthly plans the week's delivery days fall in, and the orders of the
  // plan's projects each of them lists — a project's row reads its month's
  // whole plan beside the week, not only the orders due that day
  const planMonths = new Set(schedules.map((s) => currentMonthLabel(s.ovenDate)));
  const monthMos = projectMonthMos(orders, new Set(planBoms), planMonths);
  const ledgerMos = [...new Set([...planMos, ...[...monthMos.values()].flat()])];
  // the ERP's closings of the plan's orders planned from October 2026 on — counted
  // exactly, as on the monthly tracker; the older orders' are not counted here.
  // Only the Plan Tracker's own view asks (the Cut worklist and the KPIs do not).
  const exactMos = new Set(closeout ? planMos.filter((mo) => { const o = orderOf.get(mo); return !!o && o.line !== "LV" && isCloseoutExactOrder(o); }) : []);
  const [sums, closeoutClosed] = await Promise.all([
    prisma.handoverEntry.groupBy({
      by: ["mo", "bom", "dept", "item"],
      where: { OR: [{ mo: { in: ledgerMos } }, { OR: [{ mo: null }, { mo: "" }], bom: { in: planBoms } }] },
      _sum: { qty: true },
    }),
    closeoutClosedOf([...exactMos], "TR"),
  ]);

  // ---- what EARLIER weekly plans already asked of the same orders ----
  // An order promised over several weeks is promised one piece after another,
  // the oldest plan first (promiseStart): what the earlier plans asked of it
  // fills first, and only what a stage made past that counts here. So 40 tanks
  // cut for an order two weeks ask 20 of each fill both weeks, 30 fill the
  // first and half the second, and nothing reads done in both or "ahead"
  // while the earlier week still waits. A plan asking AGAIN for what an
  // earlier week left unfinished — the order's quantity says so: the two asks
  // run past it — reads those same pieces.
  // earlier = the plans whose week began before this one's, whatever their number
  const startOf = plans.find((p) => p.planNo === active)?.startDate ?? null;
  const earlierNos = startOf ? plans.filter((p) => p.planNo !== active && p.startDate < startOf).map((p) => p.planNo) : [];
  const takenEarlier = new Map<string, number>(); // "mo|item" -> pcs earlier plans asked for
  // an order with a quantity can say when a plan asks again; one without goes by the day
  const hasQty = (mo: string) => (orderOf.get(mo)?.planQty ?? 0) > 0;
  // "mo|dept|item" -> logged before this plan began — read only for the orders
  // with NO quantity: nothing says whether this plan asks again there, so
  // what was logged before it began goes to the earlier plans (up to what
  // they asked) and what is logged during it fills it
  const doneBefore = new Map<string, number>();
  if (earlierNos.length > 0 && startOf && planMos.length > 0) {
    const unbounded = planMos.filter((mo) => !hasQty(mo));
    const [earlier, before] = await Promise.all([
      prisma.planSchedule.findMany({
        where: { planNo: { in: earlierNos }, mo: { in: planMos } },
        select: { mo: true, item: true, qty: true },
      }),
      unbounded.length > 0
        ? prisma.handoverEntry.groupBy({
            by: ["mo", "dept", "item"],
            where: { mo: { in: unbounded }, date: { lt: startOf } },
            _sum: { qty: true },
          })
        : [],
    ]);
    // all they asked of each order+component (promiseStart keeps it within the order's quantity)
    for (const e of earlier) {
      if (!(e.qty > 0)) continue;
      const k = `${e.mo}|${e.item}`;
      takenEarlier.set(k, (takenEarlier.get(k) ?? 0) + e.qty);
    }
    for (const b of before) if (b.mo) doneBefore.set(`${b.mo}|${b.dept}|${b.item}`, b._sum.qty ?? 0);
  }
  const before = (mo: string, dept: string, item: string) => doneBefore.get(`${mo}|${dept}|${item}`) ?? 0;

  // manual N/A per order: components the order does not need at all. The weekly
  // sheet may still schedule them — those promises stay VISIBLE but are never
  // counted as work owed (they will not be manufactured).
  const excludedOf = new Map(orders.map((o) => [o.mo, parseExcludedItems(o.excludedItems)]));
  // ---- what the ledger says, split by what it can be attributed to ----
  // Stage buckets. `fin` is the component's FINAL stage: shot blast for the
  // paint-exempt core, painting for everything else — a Painting row on a core
  // (or a ShotBlast row on a painted component) is not that component's finish
  // and is ignored here, exactly as the order-tagged reading has always done.
  type Pool = { cut: number; weld: number; shb: number; fin: number; delivered: number };
  const emptyPool = (): Pool => ({ cut: 0, weld: 0, shb: 0, fin: 0, delivered: 0 });
  const stageOf = (dept: string, item: string): keyof Pool | null =>
    dept === "Cut" ? "cut"
    : dept === "Welding" ? "weld"
    : dept === "Delivered" ? "delivered"
    : dept === (isPaintExempt(item as Item) ? "ShotBlast" : "Painting") ? "fin"
    : null;

  const done = new Map<string, number>(); // "mo|dept|item" — logged against an order
  // "bom|item" — logged against the PROJECT only (no order number on the row).
  // The Daily Logs form cannot record an MO and legacy log files have no MO
  // column, so this is ordinary output, not an edge case.
  const loose = new Map<string, Pool>();
  for (const s of sums) {
    const qty = s._sum.qty ?? 0;
    if (!qty) continue;
    if (s.mo) {
      // the same order can be logged under more than one BOM spelling — add up
      const k = `${s.mo}|${s.dept}|${s.item}`;
      done.set(k, (done.get(k) ?? 0) + qty);
      continue;
    }
    if (!s.bom) continue;
    const f = stageOf(s.dept, s.item);
    // every component is shot blasted — the core's shot blast is also its finish
    const blasted = s.dept === "ShotBlast";
    if (!f && !blasted) continue;
    const k = `${s.bom}|${s.item}`;
    let pool = loose.get(k);
    if (!pool) loose.set(k, (pool = emptyPool()));
    if (f) pool[f] += qty;
    if (blasted) pool.shb += qty;
  }
  const g = (mo: string, dept: string, item: string) => done.get(`${mo}|${dept}|${item}`) ?? 0;

  // ---- the waterfall: one order promised across several days hands its
  // output to the EARLIEST promise first; only the overflow flows on ----
  // lines per (mo, item): the day-quantities in date order
  const moLines = new Map<string, { d: number; qty: number; bom: string }[]>();
  for (const s of schedules) {
    if (!ITEMS.includes(s.item as Item) || !s.qty) continue;
    const k = `${s.mo}|${s.item}`;
    if (!moLines.has(k)) moLines.set(k, []);
    const lines = moLines.get(k)!;
    const d = dayNumber(s.ovenDate);
    const line = lines.find((l) => l.d === d);
    if (line) line.qty += s.qty;
    else lines.push({ d, qty: s.qty, bom: s.bom });
  }
  // alloc "mo|item|day" → the slice of the order's output this day may claim.
  // `osp` waterfalls exactly like the stage figures, so a cell can SAY how much
  // of its coverage was made outside rather than by our departments.
  // `owed` is the line's promise, so a cell can size the ERP's share to its counted orders
  type Slice = { cut: number; weld: number; shb: number; fin: number; delivered: number; osp: number; closeout: number; owed: number };
  const alloc = new Map<string, Slice>();
  // "mo|item|<dayNumber>" of an order's LAST promise in this plan -> what was
  // made past everything this plan asks of it: ahead of the plan, for the
  // order's next plan to take
  const ahead = new Map<string, WeeklyAhead>();
  // "<dayNumber>|<bom>|<item>" -> pcs this day's promise repeats from an earlier
  // day of the SAME plan. The order's quantity is the ceiling: a sheet that
  // schedules 2 on Monday and 2 again on Wednesday for an order that needs 2 is
  // asking for one thing twice, and the second ask is not work.
  const repeated = new Map<string, number>();
  // the same, per order: "<dayNumber>|<mo>|<item>" — an order's own row reads it
  const repeatedMo = new Map<string, number>();
  for (const [k, lines] of moLines) {
    lines.sort((a, b) => a.d - b.d);
    const [mo, item] = k.split("|");
    const o = orderOf.get(mo);
    const osp = o ? ospOf(o, item as Item) : 0; // outsourced pieces count as made
    const pool: Slice = {
      cut: g(mo, "Cut", item),
      weld: g(mo, "Welding", item) + osp,
      shb: g(mo, "ShotBlast", item) + osp,
      // the core's finishing IS its shot blast — it is never painted
      fin: (isPaintExempt(item as Item) ? g(mo, "ShotBlast", item) : g(mo, "Painting", item)) + osp,
      delivered: g(mo, "Delivered", item),
      osp,
      closeout: closeoutClosed(mo, item),
      owed: 0,
    };
    // the order's own quantity is the ceiling on what this plan can ask for
    const ceiling = promiseCeiling(o, item);
    const owedLines = owedAcrossDays(lines.map((l) => l.qty), ceiling);
    // the earlier weeks' promises come first: this plan's pieces begin after
    // them, or — asked again — are the order's last (promiseStart)
    const earlierOwed = takenEarlier.get(k) ?? 0;
    if (earlierOwed > 0 && hasQty(mo)) {
      // outsourced pieces and the ERP's closings were the earlier weeks' first too
      const start = promiseStart(earlierOwed, owedLines.reduce((a, b) => a + b, 0), ceiling);
      for (const f of ["weld", "shb", "fin", "delivered", "osp", "closeout"] as const) pool[f] = Math.max(0, pool[f] - start);
      // Fab never counts an outsourced piece: the earlier weeks took the
      // bought-out ones first, and only the rest of their pieces off what was cut
      pool.cut = Math.max(0, pool.cut - Math.max(0, start - osp));
    } else if (earlierOwed > 0) {
      // no quantity on the order: what was logged before this plan began went
      // to the earlier weeks, up to what they asked
      const ospBefore = Math.min(osp, earlierOwed);
      const took: Partial<Record<keyof Slice, number>> = {
        cut: before(mo, "Cut", item),
        weld: before(mo, "Welding", item) + osp,
        shb: before(mo, "ShotBlast", item) + osp,
        fin: (isPaintExempt(item as Item) ? before(mo, "ShotBlast", item) : before(mo, "Painting", item)) + osp,
        delivered: before(mo, "Delivered", item),
        osp: ospBefore,
      };
      for (const [f, v] of Object.entries(took) as [keyof Slice, number][]) {
        pool[f] = Math.max(0, pool[f] - Math.min(Math.max(0, v), earlierOwed));
      }
      // the ERP closes what was finished: the earlier weeks' finished pieces
      // took their closings with them
      pool.closeout = Math.max(0, pool.closeout - Math.min(Math.max(0, took.fin ?? 0), earlierOwed));
    }
    for (const [i, line] of lines.entries()) {
      const owedLine = owedLines[i];
      if (owedLine < line.qty) {
        const rk = `${line.d}|${line.bom}|${item}`;
        repeated.set(rk, (repeated.get(rk) ?? 0) + (line.qty - owedLine));
        const mk = `${line.d}|${mo}|${item}`;
        repeatedMo.set(mk, (repeatedMo.get(mk) ?? 0) + (line.qty - owedLine));
      }
      // a repeat owes nothing, so it claims nothing — otherwise it would eat
      // output a later real promise still needs
      const slice: Slice = { cut: 0, weld: 0, shb: 0, fin: 0, delivered: 0, osp: 0, closeout: 0, owed: owedLine };
      for (const f of ["cut", "weld", "shb", "fin", "delivered", "osp", "closeout"] as const) {
        slice[f] = Math.min(pool[f], owedLine);
        pool[f] -= slice[f];
      }
      alloc.set(`${k}|${line.d}`, slice);
    }
    // the rest was made ahead of this plan — it shows beside the order's last
    // promise here and fills the order's next plan
    const last = lines[lines.length - 1];
    if (last && (pool.cut > 0 || pool.weld > 0 || pool.shb > 0 || pool.fin > 0)) {
      ahead.set(`${k}|${last.d}`, { cut: Math.max(0, pool.cut), weld: Math.max(0, pool.weld), shb: Math.max(0, pool.shb), finish: Math.max(0, pool.fin) });
    }
  }

  // ---- the monthly plan beside the week: each order's quantity for the
  // component and what is still left of it at every stage, over the whole
  // order whatever week it was done in (outsourced pieces are never ours) ----
  const monthOf = (mo: string, it: Item): WeeklyMonth | null => {
    const o = orderOf.get(mo);
    if (!o || excludedOf.get(mo)?.has(it)) return null;
    const req = promiseCeiling(o, it);
    if (!Number.isFinite(req) || req <= 0) return null;
    const own = req - ospOf(o, it);
    // a closed order has nothing left to make, whatever its stages recorded
    const left = (made: number) => (o.status === "closed" ? 0 : Math.max(0, own - made));
    const fin = isPaintExempt(it) ? g(mo, "ShotBlast", it) : g(mo, "Painting", it);
    return { req, left: { cut: left(g(mo, "Cut", it)), weld: left(g(mo, "Welding", it)), shb: left(g(mo, "ShotBlast", it)), finish: left(fin), delivered: left(g(mo, "Delivered", it)) } };
  };
  /** The orders' monthly plan added up — each order's left on its own, so
   *  one order made past its quantity never hides another's gap. */
  const monthSum = (mos: readonly string[], it: Item): WeeklyMonth | null => {
    let sum: WeeklyMonth | null = null;
    for (const mo of mos) {
      const m = monthOf(mo, it);
      if (!m) continue;
      if (!sum) { sum = { req: m.req, left: { ...m.left } }; continue; }
      sum.req += m.req;
      for (const k of Object.keys(m.left) as (keyof WeeklyMonth["left"])[]) sum.left[k] += m.left[k];
    }
    return sum;
  };

  /** One order's own row of a project's day: its promise, its waterfall slice,
   *  capped like the project's (pieces with no MO stay on the project's row). */
  const orderRow = (d: number, mo: string, moReq: Partial<Record<Item, number>>): WeeklyPlanMoRow => {
    const items: WeeklyPlanMoRow["items"] = {};
    const month: NonNullable<WeeklyPlanMoRow["month"]> = {};
    let req = 0;
    for (const it of ITEMS) {
      const r = moReq[it] ?? 0;
      if (!r) continue;
      const excluded = !!excludedOf.get(mo)?.has(it);
      const na = excluded ? r : 0;
      const over = Math.min(repeatedMo.get(`${d}|${mo}|${it}`) ?? 0, r - na);
      const owed = r - na - over;
      const slice = alloc.get(`${mo}|${it}|${d}`);
      const cap = (v: number | undefined) => Math.min(v ?? 0, owed);
      const ah = ahead.get(`${mo}|${it}|${d}`);
      const counted = exactMos.has(mo);
      const cell: WeeklyPlanCell = {
        req: r, na, over, osp: cap(slice?.osp), cut: cap(slice?.cut), weld: cap(slice?.weld), shb: cap(slice?.shb), finish: cap(slice?.fin), delivered: cap(slice?.delivered),
        ...(ah ? { ahead: ah } : {}),
        ...(closeout ? { closeout: counted ? Math.min(slice?.closeout ?? 0, owed) : null, closeoutOf: counted ? owed : undefined } : {}),
        mos: excluded ? [] : [mo],
      };
      items[it] = cell;
      const m = monthOf(mo, it);
      if (m) month[it] = m;
      req += owed;
    }
    return { mo, urgent: !!orderOf.get(mo)?.urgent, req, items, month };
  };

  // ---- gather the promises per delivery day × project, folding the MOs in ----
  type Draft = {
    bom: string;
    soi: string | null;
    description: string | null;
    urgent: boolean;
    req: Partial<Record<Item, number>>;
    na: Partial<Record<Item, number>>; // the slice of req scheduled from N/A orders
    mos: Set<string>; // the orders this project owes on this day — the progress to read
    moReq: Map<string, Partial<Record<Item, number>>>; // each order's own promise today
  };
  const todayD = dayNumber(factoryToday());
  const dayMeta = new Map<number, { iso: string; date: Date }>();
  const drafts = new Map<string, Draft>(); // "<dayNumber>|<bom>"

  for (const s of schedules) {
    if (!ITEMS.includes(s.item as Item) || !s.qty) continue; // a stray component name, or an empty promise
    const item = s.item as Item;
    const d = dayNumber(s.ovenDate);
    if (!dayMeta.has(d)) dayMeta.set(d, { iso: toISODate(s.ovenDate), date: s.ovenDate });

    const key = `${d}|${s.bom}`;
    let draft = drafts.get(key);
    if (!draft) {
      draft = { bom: s.bom, soi: s.soi ?? null, description: s.description ?? null, urgent: false, req: {}, na: {}, mos: new Set(), moReq: new Map() };
      drafts.set(key, draft);
    }
    draft.req[item] = (draft.req[item] ?? 0) + s.qty;
    // scheduled against an order that doesn't need this component — the promise
    // stays visible, but it is not work we will do
    if (excludedOf.get(s.mo)?.has(item)) draft.na[item] = (draft.na[item] ?? 0) + s.qty;
    draft.mos.add(s.mo);
    const mr = draft.moReq.get(s.mo) ?? {};
    mr[item] = (mr[item] ?? 0) + s.qty;
    draft.moReq.set(s.mo, mr);
    draft.soi ??= s.soi ?? orderOf.get(s.mo)?.soi ?? null;
    draft.description ??= s.description ?? null;
    if (orderOf.get(s.mo)?.urgent) draft.urgent = true;
  }

  // ---- turn each project's promise into capped per-department progress ----
  const days = new Map<number, WeeklyPlanDay>();
  // earliest delivery day first, so the project-level pool below fills the
  // promise that came due first — the same rule the order-tagged waterfall uses
  const ordered = [...drafts.entries()].sort(
    (a, b) => Number(a[0].slice(0, a[0].indexOf("|"))) - Number(b[0].slice(0, b[0].indexOf("|"))),
  );
  for (const [key, draft] of ordered) {
    const d = Number(key.slice(0, key.indexOf("|")));
    let day = days.get(d);
    if (!day) {
      const iso = dayMeta.get(d)!.iso;
      day = {
        iso,
        label: formatDate(iso),
        isToday: d === todayD,
        isPast: d < todayD,
        req: 0,
        covered: 0,
        items: [],
        rows: [],
      };
      days.set(d, day);
    }

    const items: WeeklyPlanRow["items"] = {};
    const month: NonNullable<WeeklyPlanRow["month"]> = {};
    let rowReq = 0;
    for (const it of ITEMS) {
      const req = draft.req[it] ?? 0;
      if (!req) continue; // not this day's business — leave it out entirely
      // pcs the plan asked for but the order marked N/A — visible, never owed.
      // Only what remains is a promise to manufacture; every figure caps there.
      const na = Math.min(draft.na[it] ?? 0, req);
      // pcs this day repeats from an earlier promise of the same plan — the
      // order does not need them twice, so they are shown but never owed
      const over = Math.min(repeated.get(`${d}|${draft.bom}|${it}`) ?? 0, req - na);
      const owed = req - na - over;
      // each order contributes THIS day's waterfall slice — output already
      // claimed by an earlier promise never shows up again
      let cut = 0, weld = 0, shb = 0, fin = 0, delivered = 0, osp = 0, closeoutDone = 0, closeoutOf = 0, closeoutCounted = false;
      const mos: string[] = [];
      let aheadOf: WeeklyAhead | undefined;
      for (const mo of draft.mos) {
        const slice = alloc.get(`${mo}|${it}|${d}`);
        if (!slice) continue; // this order owes a different component today
        const ah = ahead.get(`${mo}|${it}|${d}`);
        if (ah) {
          aheadOf ??= { cut: 0, weld: 0, shb: 0, finish: 0 };
          for (const f of ["cut", "weld", "shb", "finish"] as const) aheadOf[f] += ah[f];
        }
        // an order that marked the component N/A cannot receive output
        if (!excludedOf.get(mo)?.has(it)) mos.push(mo);
        cut += slice.cut;
        weld += slice.weld;
        shb += slice.shb;
        fin += slice.fin;
        delivered += slice.delivered;
        osp += slice.osp;
        if (exactMos.has(mo)) { closeoutDone += slice.closeout; closeoutOf += slice.owed; closeoutCounted = true; }
      }
      // pieces logged against the project with no order number fill whatever
      // the order-tagged figures left short — they belong to this project and
      // to no particular order, so this promise is the only place to read them
      const pool = loose.get(`${draft.bom}|${it}`);
      if (pool) {
        const take = (have: number, f: keyof typeof pool) => {
          // a return is logged as a negative row — it can shrink the pool, but
          // it must never subtract from what an order already accounted for
          const gap = Math.max(0, Math.min(pool[f], owed - have));
          pool[f] -= gap;
          return have + gap;
        };
        cut = take(cut, "cut");
        weld = take(weld, "weld");
        shb = take(shb, "shb");
        fin = take(fin, "fin");
        delivered = take(delivered, "delivered");
      }
      const cap = (v: number) => Math.min(v, owed);
      items[it] = { req, na, over, osp: cap(osp), cut: cap(cut), weld: cap(weld), shb: cap(shb), finish: cap(fin), delivered: cap(delivered), ...(aheadOf ? { ahead: aheadOf } : {}), ...(closeout ? { closeout: closeoutCounted ? Math.min(closeoutDone, closeoutOf) : null, closeoutOf: closeoutCounted ? closeoutOf : undefined } : {}), mos: mos.sort() };
      // the project's month: every order its monthly plan lists, and the ones due today
      const m = monthSum([...new Set([...(monthMos.get(`${currentMonthLabel(dayMeta.get(d)!.date)}|${draft.bom}`) ?? []), ...mos])], it);
      if (m) month[it] = m;
      rowReq += owed;
      day.covered += cap(fin);
    }
    // a project whose every promise today is N/A still shows (so the plan's ask
    // stays on the sheet) — it just carries no work and no percentage
    if (Object.keys(items).length === 0) continue;

    day.req += rowReq;
    const rowMos = [...draft.mos].sort();
    day.rows.push({
      bom: draft.bom, soi: draft.soi, description: draft.description, urgent: draft.urgent, mos: rowMos, req: rowReq, items, month,
      ...(rowMos.length > 1 ? { orders: rowMos.map((mo) => orderRow(d, mo, draft.moReq.get(mo) ?? {})) } : {}),
    });
  }

  for (const day of days.values()) {
    // the columns THIS day needs, in pipeline order — an empty column is noise
    day.items = ITEMS.filter((it) => day.rows.some((r) => r.items[it]));
    // urgent first, then the biggest promise, then by name so rows never jump
    day.rows.sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.req - a.req || (a.bom < b.bom ? -1 : 1));
  }

  const byDay = [...days.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  return {
    planNo: active,
    planNos,
    currentPlanNo: current,
    days: byDay,
    req: byDay.reduce((s, d) => s + d.req, 0),
    covered: byDay.reduce((s, d) => s + d.covered, 0),
  };
}

/** The weekly plans that still list `mos` — or, with none given, an open
 *  order — each as its days, the OLDEST plan first: a total typed on a
 *  merged BOM row fills what they still ask, oldest week first
 *  (spreadWeeksFirst), before anything runs ahead of the plans. */
export async function getWeekPlansAsking(mos?: readonly string[]): Promise<WeeklyPlanDay[][]> {
  const wanted = mos ? [...mos] : (await prisma.masterOrder.findMany({ where: { status: "open" }, select: { mo: true } })).map((o) => o.mo);
  if (wanted.length === 0) return [];
  const listed = await prisma.planSchedule.findMany({ where: { planNo: { gt: 0 }, mo: { in: wanted } }, distinct: ["planNo"], select: { planNo: true } });
  if (listed.length === 0) return [];
  // oldest by the week it starts, not by its number — week 1 of a new year comes after week 52
  const plans = await prisma.plan.findMany({ where: { planNo: { in: listed.map((p) => p.planNo) } }, select: { planNo: true }, orderBy: [{ startDate: "asc" }, { planNo: "asc" }] });
  const weeks = await Promise.all(plans.map((p) => getWeeklyPlanTracker(p.planNo)));
  return weeks.map((w) => w.days);
}
