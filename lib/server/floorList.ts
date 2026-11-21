import "server-only";
import { prisma } from "@/lib/db";
import { ITEMS, UPSTREAM_OF, deptLabel, itemEligible, ospOf, parseItemList, type FloorDept, type Item } from "@/lib/domain/constants";
import { dayNumber, factoryDayStart, parseISODate } from "@/lib/domain/dates";
import { fabAsks, floorFabLines, floorLines, floorLvLines, floorWait, type FloorExtra, type FloorLine, type FloorOrder } from "@/lib/domain/floorList";
import { isOnHold } from "@/lib/domain/hold";
import { LV_PRESS, LV_STAGE_LABEL, isLvTrackerStage, lvStageBefore, lvStepsOf, type LvFloorStage } from "@/lib/domain/lv";
import { LV_ITEMS, lvLedgerKeys } from "@/lib/domain/meterBox";
import { shownStageTotal } from "@/lib/domain/trackerEdit";
import { weeklyNeedByMo, weeklyStageOfDept, type WeeklyPlanDay } from "@/lib/domain/weeklyPlanView";
import { getSettings } from "./data";
import { ledgerItemWhere, withLine } from "./line";
import { loadAllHandoverOf, loadMasterOrdersOf, type LedgerRow } from "./loads";
import { getLvTracker } from "./lvTracker";
import { getWeekPlansAsking } from "./weeklyPlanTracker";
import { getRecordingSlot, type LedgerSlot } from "./recordingSlot";
import type { RecordingSlot } from "@/lib/domain/recordingSlot";

// A Floor page's lines to record on (lib/domain/floorList.ts): what the
// department before handed over and this one has not done yet. The figures
// are the Plan Tracker's own — the ledger's totals per order, each capped at
// the order's quantity — so the line's figure is the one the recording
// action measures a typed total from. How long a line has waited is read off
// the same ledger: the dated records of the department before, used up
// oldest first by what is done here (floorWait) — so every line has its
// wait, in a weekly plan or not. Fabrication, the first stage, has nothing
// handed to it: its lines are what the weekly plans ask of it by today
// (getFabFloorList).

/** A row's dated records, as floorWait reads them — `now` on one made on the day and shift being recorded now,
 *  `typed` on one a person typed on the factory's day. */
type Dated = { d: number; qty: number; now?: boolean; typed?: boolean };
const push = (m: Map<string, Dated[]>, k: string, e: Dated) => { (m.get(k) ?? m.set(k, []).get(k)!).push(e); };

export interface FloorListData {
  /** Whose lines these are: a transformer department's, or a panel stage's. */
  line: "TR" | "LV";
  /** The ledger department the records go under (Cut, Welding, ShotBlast, Painting; a panel's Bending, Painting). */
  dept: string;
  /** Fabrication's page alone — the line's first stage, whose lines are what
   *  the weekly plans ask of it by today: how many days before a delivery
   *  day its promise is due. */
  plan?: { leadDays: number };
  /** The department's name, and the one that hands it its lines. */
  label: string;
  fromLabel: string;
  lines: FloorLine[];
  /** What each weekly plan still asks at this stage, "mo|item" → pieces, the
   *  oldest plan first — a transformer line's figure fills these first. */
  weekNeeds: Record<string, number>[];
  /** The day and shift a record made now counts on — what "recorded today" reads — and whether that day is today. */
  recording: RecordingSlot & { today: boolean };
  /** The Plan Tracker types this department too (the panels' Bending): the one total, from either screen. */
  trackerTypes?: boolean;
}

/** The records on the day and shift being recorded now (the plant's
 *  recording windows): in the morning the night shift's of the working day
 *  before — what is being typed — later today's day shift's. */
const onSlot = (slot: LedgerSlot) => ({ date: slot.date, ...(slot.shift === "S9" ? { OR: [{ shift: "S9" }, { shift: null }] } : { shift: slot.shift }) });
/** Whether a row's shift is the slot's — a row with none (an import, one dated by hand) reads with the day shift's. */
const slotShift = (slot: LedgerSlot, shift: string | null) => (shift ?? "S9") === slot.shift;

/** The records a person typed: on a Floor page, the Plan Tracker (a photo's rows, checked, among them) or a machine card — not an import, a transfer entered from its note or a return. */
const TYPED_SOURCES = ["floor", "tracker", "worklist", "photo"];
/** Typed on the factory's day `dayISO`, by when the record was made — whatever day and shift it counts on. */
const typedOn = (dayISO: string) => ({ source: { in: TYPED_SOURCES }, createdAt: { gte: factoryDayStart(dayISO) ?? new Date() } });

/** A transformer department's records summed per order and component, "mo|item" → pieces. */
async function sumByRow(dept: string, where: object): Promise<Map<string, number>> {
  const sums = await prisma.handoverEntry.groupBy({
    by: ["mo", "item"],
    // the transformers' own rows: a panel's Painting shares the department's name
    where: { mo: { not: null }, dept, ...where, ...ledgerItemWhere("TR") },
    _sum: { qty: true },
  });
  const out = new Map<string, number>();
  for (const s of sums) if (s.mo) out.set(`${s.mo}|${s.item}`, s._sum.qty ?? 0);
  return out;
}

/** What a transformer department recorded on the day and shift being recorded now, "mo|item" → pieces. */
const recordedNow = (dept: string, slot: LedgerSlot) => sumByRow(dept, onSlot(slot));
/** What a transformer department typed today, "mo|item" → pieces: a figure typed in the morning counts on the
 *  night shift before, and its line stays for the day after that shift's window closes. */
const typedToday = (dept: string, dayISO: string) => sumByRow(dept, typedOn(dayISO));

/** The ledger's totals, "mo|dept|item" → pieces. */
function ledgerTotals(ledger: readonly LedgerRow[]): Map<string, number> {
  const total = new Map<string, number>();
  for (const e of ledger) {
    if (!e.mo) continue;
    const k = `${e.mo}|${e.dept}|${e.item}`;
    total.set(k, (total.get(k) ?? 0) + e.qty);
  }
  return total;
}

/** The open transformer orders as the Plan Tracker reads them — each stage's
 *  total capped at the order's quantity — in the fill order given. */
function openFloorOrders(orders: Awaited<ReturnType<typeof loadMasterOrdersOf>>, total: ReadonlyMap<string, number>): FloorOrder[] {
  return orders.filter((o) => o.status === "open").map((o) => {
    const excluded = parseItemList(o.excludedItems);
    const at = (d: string, it: Item) => shownStageTotal(total.get(`${o.mo}|${d}|${it}`) ?? 0, o.planQty);
    const items: FloorOrder["items"] = {};
    for (const it of ITEMS) {
      items[it] = {
        cut: at("Cut", it), weld: at("Welding", it), shp: at("ShotBlast", it), paint: at("Painting", it), delivered: at("Delivered", it),
        osp: ospOf(o, it), needed: itemEligible(it, o) && !excluded.has(it),
      };
    }
    return { mo: o.mo, bom: o.bom, description: [o.kva, o.rating].filter(Boolean).join(" · "), urgent: o.urgent || o.priority, onHold: isOnHold(o), required: o.planQty, items };
  });
}

/** What each weekly plan still asks, at a department's stage, of the orders
 *  the merged lines spread over, "mo|item" → pieces, the oldest plan first —
 *  the spread fills those first (spreadWeeksFirst). */
function weekNeedsOf(weeks: readonly (readonly WeeklyPlanDay[])[], dept: string, merged: readonly FloorLine[]): Record<string, number>[] {
  const mos = new Set(merged.flatMap((l) => l.rows.map((r) => r.mo)));
  const items = [...new Set(merged.map((l) => l.item as Item))];
  return weeks.map((days) => {
    const out: Record<string, number> = {};
    for (const item of items) {
      const stage = weeklyStageOfDept(dept, item);
      if (stage) for (const [mo, n] of weeklyNeedByMo(days, item, stage)) if (n > 0 && mos.has(mo)) out[`${mo}|${item}`] = n;
    }
    return out;
  }).filter((w) => Object.keys(w).length > 0);
}

/** A transformer department's lines for the day: Welding, Shot Blast or
 *  Painting. `preview` also reads what the weekly plans still ask — only
 *  whoever records needs it, for the words under a merged line's box. */
export async function getFloorList(dept: FloorDept, dayISO: string, { preview = true }: { preview?: boolean } = {}): Promise<FloorListData> {
  const day = parseISODate(dayISO) ?? new Date();
  const from = UPSTREAM_OF[dept]!;
  const slot = await getRecordingSlot();
  const [orders, ledger, today, typed] = await Promise.all([
    loadMasterOrdersOf("TR"), // the fill order
    // the transformers' ledger (request-cached): the totals per order, stage
    // and component, and when the department before handed each piece over
    loadAllHandoverOf("TR"),
    // what this department recorded on the day and shift a figure typed now lands on
    recordedNow(dept, slot),
    typedToday(dept, dayISO),
  ]);
  const total = ledgerTotals(ledger);
  const handed = new Map<string, Dated[]>();
  const dayNo = dayNumber(day);
  for (const e of ledger) if (e.mo && e.dept === from) push(handed, `${e.mo}|${e.item}`, { d: dayNumber(e.date), qty: e.qty });
  const open = openFloorOrders(orders, total);
  const extra = (mo: string, item: Item): FloorExtra => ({
    today: today.get(`${mo}|${item}`) ?? 0,
    typed: typed.get(`${mo}|${item}`) ?? 0,
    ...floorWait(handed.get(`${mo}|${item}`) ?? [], total.get(`${mo}|${dept}|${item}`) ?? 0, dayNo),
  });
  const lines = floorLines(open, dept, extra);

  // what the weekly plans still ask of the orders a merged line spreads over,
  // at this department's stage — the spread fills those first (spreadWeeksFirst)
  const merged = preview ? lines.filter((l) => l.rows.length > 1 && l.waiting > 0) : [];
  const weeks = merged.length > 0 ? await withLine("TR", () => getWeekPlansAsking([...new Set(merged.flatMap((l) => l.rows.map((r) => r.mo)))])) : [];
  return { line: "TR", dept, label: deptLabel(dept), fromLabel: deptLabel(from), lines, weekNeeds: weekNeedsOf(weeks, dept, merged), recording: { dayISO: slot.dayISO, shift: slot.shift, today: slot.dayISO === dayISO } };
}

/** Fabrication's lines for the day — the transformers' first stage, which
 *  records here and on the Plan Tracker alike: what the weekly plans ask of
 *  it by today and is not cut yet, the backlog with it (floorFabLines). A
 *  promise is due `leadCut` days before its delivery day (Settings). The
 *  plans are read as the weekly Plan Tracker reads them, so a line's figure
 *  is that screen's, and a typed figure fills what they ask first. */
export async function getFabFloorList(dayISO: string): Promise<FloorListData> {
  const slot = await getRecordingSlot();
  const [orders, ledger, today, typed, settings, weeks] = await Promise.all([
    loadMasterOrdersOf("TR"), // the fill order
    loadAllHandoverOf("TR"),
    recordedNow("Cut", slot),
    typedToday("Cut", dayISO),
    getSettings(),
    // every weekly plan that still lists an open order, the oldest first
    withLine("TR", () => getWeekPlansAsking()),
  ]);
  const open = openFloorOrders(orders, ledgerTotals(ledger));
  const lines = floorFabLines(open, fabAsks(weeks, dayISO, settings.leadCut), dayISO, (mo, item) => today.get(`${mo}|${item}`) ?? 0, (mo, item) => typed.get(`${mo}|${item}`) ?? 0);
  const merged = lines.filter((l) => l.rows.length > 1 && l.waiting > 0);
  return {
    line: "TR", dept: "Cut", label: deptLabel("Cut"), fromLabel: "the weekly plan", lines, weekNeeds: weekNeedsOf(weeks, "Cut", merged),
    recording: { dayISO: slot.dayISO, shift: slot.shift, today: slot.dayISO === dayISO }, plan: { leadDays: settings.leadCut },
  };
}

/** A panel stage's lines for the day: Bending or Painting. */
export async function getLvFloorList(stage: LvFloorStage, dayISO: string): Promise<FloorListData> {
  const day = parseISODate(dayISO) ?? new Date();
  const dayNo = dayNumber(day);
  const before = lvStageBefore(stage);
  const [tracker, slot] = await Promise.all([getLvTracker(), getRecordingSlot()]);
  const rows = tracker.filter((r) => r.status === "open");
  // the day and shift a figure typed now lands on: what "recorded today" counts
  const slotNo = dayNumber(slot.date);
  // the open orders' records at the stage and at the ones that feed it — a
  // part pressed after its punch is fed by its press
  const entries = rows.length === 0 ? [] : await prisma.handoverEntry.findMany({
    where: { mo: { in: rows.map((r) => r.mo) }, item: { in: [...LV_ITEMS] }, dept: { in: before === "Punching" ? [before, LV_PRESS, stage] : [before, stage] } },
    select: { mo: true, item: true, dept: true, qty: true, date: true, shift: true, source: true, createdAt: true },
  });
  const dayStart = (factoryDayStart(dayISO) ?? new Date()).getTime();
  const dated = new Map<string, Dated[]>();
  for (const e of entries) {
    if (!e.mo) continue;
    const d = dayNumber(e.date);
    push(dated, `${e.mo}|${e.item}|${e.dept}`, { d, qty: e.qty, now: d === slotNo && slotShift(slot, e.shift), typed: TYPED_SOURCES.includes(e.source) && e.createdAt.getTime() >= dayStart });
  }
  // a unit's records at a step: a whole-box record counts for each of its parts (lvLedgerKeys)
  // — on a part a box takes several of, as that many pieces a box
  const at = (mo: string, item: string, step: Parameters<typeof lvLedgerKeys>[1]) =>
    lvLedgerKeys(item, step).flatMap(([it, dept, times]) => (dated.get(`${mo}|${it}|${dept}`) ?? []).map((e) => (times === 1 ? e : { ...e, qty: e.qty * times })));
  const sum = (list: Dated[], only?: "now" | "typed") => list.reduce((s, e) => (!only || e[only] ? s + e.qty : s), 0);
  const lines = floorLvLines(
    rows.map((r) => ({
      mo: r.mo, bom: r.bom, description: [r.product, r.customer].filter(Boolean).join(" · "),
      urgent: r.urgent || r.priority, onHold: r.hold.onHold, state: r.state, kind: r.mbKind, parts: r.parts,
    })),
    stage,
    (mo, item, state) => {
      const here = at(mo, item, stage);
      const steps = lvStepsOf(state);
      return { today: sum(here, "now"), typed: sum(here, "typed"), ...floorWait(at(mo, item, steps[steps.indexOf(stage) - 1]), sum(here), dayNo) };
    },
  );
  return { line: "LV", dept: stage, label: `LV ${LV_STAGE_LABEL[stage]}`, fromLabel: LV_STAGE_LABEL[lvStageBefore(stage)], lines, weekNeeds: [], recording: { dayISO: slot.dayISO, shift: slot.shift, today: slot.dayISO === dayISO }, ...(isLvTrackerStage(stage) ? { trackerTypes: true } : {}) };
}
