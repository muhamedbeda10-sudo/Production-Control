// The Floor's lines: what a department after the first records, and on what.
//
// The Plan Tracker types each line's first stage only (Fab; the panels'
// Punch). Whatever that stage finishes goes down to the next department's
// Floor page as a line: what the department before handed over, what this
// one has done of it and what still waits. The department records there —
// and what it finishes goes down to the one after it:
//
//   transformers  Fabrication → Welding → Shot Blast → Painting
//   LV panels     Punching → Bending → Painting
//
// Fabrication — the transformers' first stage — records in BOTH places: the
// Plan Tracker's Fab column, and its own Floor page, whose lines are what the
// weekly plans ask of it by today: a promise is Fabrication's `lead` days
// (Settings: 4) before its delivery day, and one whose day has passed with
// pieces still to cut is its backlog (floorFabLines).
//
// A transformer line is a BOM's component over its open orders (the Plan
// Tracker's merged row): a figure typed on it is spread over the MOs in the
// fill order, as on the tracker. A panel's line is one order — or one part
// of an order made part by part. The figures are the trackers' own (the
// ledger, each order capped at its quantity) and the room is the chain's
// (capsFor, lvCaps), so the line, the tracker's cell and the action that
// writes cannot disagree. Pure — the rows come from lib/server/floorList.ts.

import { DELIVERED_STAGE, ITEMS, ITEM_NAME, UPSTREAM_OF, finishDeptOf, isPaintExempt, stageValue, type FloorDept, type Item } from "./constants";
import { addDaysISO, daysBetweenISO } from "./dateSlicer";
import { dateFromDayNumber, toISODate } from "./dates";
import { capsFor, spreadWeeksFirst, spreadWords, type GroupMember } from "./groupSpread";
import { LV_ITEM, LV_PRESS, LV_STAGE_LABEL, lvCaps, lvFed, lvStepOf, lvWaiting, type LvFloorStage, type LvMakeStep, type LvState } from "./lv";
import { lvItemLabelCounted, type MbKind, type MbPartState } from "./meterBox";
import { owedOf, type WeeklyPlanCell, type WeeklyPlanDay } from "./weeklyPlanView";

/** One recordable row of a line: an order's component, or a panel order / part. */
export interface FloorRow {
  mo: string;
  /** What the department before handed over, to date. */
  received: number;
  /** Done here, to date — the figure a typed total is measured from. */
  done: number;
  /** Received and not done here yet: what the row can still take. On
   *  Fabrication's page, what the weekly plans ask of it by today and is not
   *  cut yet. */
  waiting: number;
  /** Only where it is more than what waits (Fabrication: the whole order's
   *  open pieces): what the order can still take here — a merged line's
   *  figure is spread by it, as the Plan Tracker spreads it. */
  room?: number;
  /** Done here and not taken on by the next department: what can be taken back. */
  takeBack: number;
  /** Recorded here today. */
  today: number;
  /** Typed here today by a person — on the factory's day, by when the record
   *  was made, whatever day and shift it counts on: a figure typed in the
   *  morning counts on the night shift before, and is off `today` once that
   *  shift's window closes. */
  typed: number;
  onHold: boolean;
  urgent: boolean;
  /** The day the oldest piece still waiting was handed over, or null — nothing
   *  waits, or no dated record of the department before says when. */
  sinceISO: string | null;
  /** Days that piece has stood here since (0 = handed over today), or null. */
  ageDays: number | null;
}

export interface FloorLine {
  key: string;
  bom: string;
  /** The ledger item the records go on: a component, the panel or a part. */
  item: string;
  /** What that item reads as ("Tank", "Panel", "DM Box assy"). */
  itemLabel: string;
  /** The ledger stage the line records when it is not its page's own: a
   *  pressed part's press, listed on LV Punching beside its punch. */
  step?: string;
  /** Fabrication's page alone: which of its three tables the line stands in —
   *  due today, the backlog (due on an earlier day), or what is left of the
   *  open orders no plan asks for by today (cut ahead, or never planned). */
  section?: FabSection;
  /** The order's own words: kVA and rating, or the panel's product and customer. */
  description: string;
  /** Its orders, in the fill order — one on a panel's line. */
  rows: FloorRow[];
  received: number;
  done: number;
  waiting: number;
  takeBack: number;
  today: number;
  /** Typed on it today, whatever day and shift it counts on (FloorRow.typed). */
  typed: number;
  urgent: boolean;
  /** Its longest wait: the day the oldest piece waiting on one of its rows
   *  was handed over, and the days it has stood here since. */
  sinceISO: string | null;
  ageDays: number | null;
  /** Rows on hold — they take no part in a record until released. */
  held: number;
  /** Nothing waits on it and nothing was recorded or typed on it today, but
   *  the next department has not taken all of it yet: it is off the day's
   *  list and kept only so a figure recorded on an earlier day can still be
   *  taken back. */
  finished: boolean;
}

/** What only the dated records know of a row: what was recorded here today,
 *  and since when its oldest waiting piece stands here (floorWait). */
export interface FloorExtra {
  today?: number;
  /** Typed here on the factory's day, whatever day and shift it counts on. */
  typed?: number;
  sinceISO?: string | null;
  ageDays?: number | null;
}

const NO_EXTRA: FloorExtra = {};

/** One transformer order, as the Plan Tracker reads it. */
export interface FloorOrder {
  mo: string;
  bom: string;
  description: string;
  urgent: boolean;
  onHold: boolean;
  required: number;
  /** Per component: the stage totals, the outsourced share, and whether the order needs it. */
  items: Partial<Record<Item, { cut: number; weld: number; shp: number; paint: number; delivered: number; osp: number; needed: boolean }>>;
}

function lineOf(key: string, bom: string, item: string, itemLabel: string, description: string, rows: FloorRow[]): FloorLine {
  const sum = (f: (r: FloorRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  const waitingRows = rows.filter((r) => r.waiting > 0);
  const since = waitingRows.map((r) => r.sinceISO).filter((d): d is string => !!d).sort()[0] ?? null;
  const ages = waitingRows.map((r) => r.ageDays).filter((a): a is number => a !== null);
  const waiting = sum((r) => r.waiting);
  const today = sum((r) => r.today);
  const typed = sum((r) => r.typed);
  return {
    key, bom, item, itemLabel, description, rows,
    received: sum((r) => r.received), done: sum((r) => r.done), waiting, takeBack: sum((r) => r.takeBack), today, typed,
    // a line someone recorded on today stays for the whole day — a figure typed
    // by mistake is still in sight after the shift it counts on has closed
    finished: waiting <= 0 && today === 0 && typed === 0,
    urgent: rows.some((r) => r.urgent && r.waiting > 0),
    sinceISO: since, ageDays: ages.length ? Math.max(...ages) : null,
    held: rows.filter((r) => r.onHold).length,
  };
}

/** A line is on the day's list while something waits on it — or something
 *  was recorded on it today, on the shift being recorded now or typed earlier
 *  in the day. One with neither is kept, as `finished`, only
 *  while the next department has not taken all of it: a wrong figure of an
 *  earlier day can then still be taken back. */
const listed = (l: FloorLine) => !l.finished || l.takeBack > 0;

/** The day's lines first — the longest wait on top, a line whose wait is not
 *  known last; then the urgent; else the order given (the fill order) — and
 *  the finished ones after them. */
function sortLines(lines: FloorLine[]): FloorLine[] {
  return lines
    .map((l, i) => ({ l, i }))
    .sort((a, b) => Number(a.l.finished) - Number(b.l.finished) || (b.l.ageDays ?? -1) - (a.l.ageDays ?? -1) || Number(b.l.urgent) - Number(a.l.urgent) || a.i - b.i)
    .map((x) => x.l);
}

/** A row's wait as the line shows it: only while something waits on it. */
const waitOf = (waiting: number, x: FloorExtra) => (waiting > 0 ? { sinceISO: x.sinceISO ?? null, ageDays: x.ageDays ?? null } : { sinceISO: null, ageDays: null });

/**
 * Since when the oldest piece still waiting stands at a department. `handed`
 * are the dated records of the department before on the row, `done` is what
 * this department has recorded on it, `today` the factory's day — all as day
 * numbers (dayNumber). A minus the department before recorded (a figure
 * corrected, a piece sent back) comes off its latest records up to that day
 * — a correction is of a recent figure, and the longer wait is never hidden;
 * what is left is used up oldest first by what was done here, and the first
 * record with a piece left over is the oldest one waiting. Null when nothing
 * is left over.
 */
export function floorWait(handed: readonly { d: number; qty: number }[], done: number, today: number): { sinceISO: string; ageDays: number } | null {
  const oldest = floorWaiting(handed, done)[0];
  return oldest ? { sinceISO: toISODate(dateFromDayNumber(oldest.d)), ageDays: Math.max(0, today - oldest.d) } : null;
}

/** The pieces still waiting behind floorWait, by the day they were handed over, the oldest first:
 *  what is left of each dated record once the minus records and what was done here are taken off. */
export function floorWaiting(handed: readonly { d: number; qty: number }[], done: number): { d: number; qty: number }[] {
  const left = handed.filter((h) => h.qty > 0).sort((a, b) => a.d - b.d).map((h) => ({ ...h }));
  for (const back of handed.filter((h) => h.qty < 0).sort((a, b) => a.d - b.d)) {
    let off = -back.qty;
    // the latest records up to the minus first; a minus dated before every record comes off the earliest
    const upTo = left.filter((h) => h.d <= back.d).reverse();
    for (const h of [...upTo, ...left.filter((x) => x.d > back.d)]) {
      const take = Math.min(off, h.qty);
      h.qty -= take;
      off -= take;
      if (off <= 0) break;
    }
  }
  let credit = Math.max(0, done);
  return left.flatMap((h) => {
    const used = Math.min(credit, h.qty);
    credit -= used;
    return h.qty - used > 0 ? [{ d: h.d, qty: h.qty - used }] : [];
  });
}

/**
 * A transformer department's lines: per BOM and component, the open orders
 * the department before has handed pieces to — what was received, what is
 * done here, what waits. `orders` are the OPEN orders in the fill order; an
 * order on hold stays in its line and takes nothing. Painting never lists
 * the core frame (shot blast is its last stage).
 */
export function floorLines(orders: readonly FloorOrder[], dept: FloorDept | typeof DELIVERED_STAGE, extra: (mo: string, item: Item) => FloorExtra = () => NO_EXTRA): FloorLine[] {
  // Delivered takes what each component finished: its painting, the core's shot blast
  const fromOf = (item: Item) => (dept === DELIVERED_STAGE ? finishDeptOf(item) : UPSTREAM_OF[dept]!);
  const byBom = new Map<string, FloorOrder[]>();
  for (const o of orders) (byBom.get(o.bom) ?? byBom.set(o.bom, []).get(o.bom)!).push(o);
  const out: FloorLine[] = [];
  for (const [bom, members] of byBom) {
    for (const item of ITEMS) {
      if (dept === "Painting" && isPaintExempt(item)) continue;
      const rows: FloorRow[] = [];
      for (const o of members) {
        const c = o.items[item];
        if (!c || !c.needed) continue;
        const received = stageValue(c, fromOf(item));
        const done = stageValue(c, dept);
        const x = extra(o.mo, item);
        if (received <= 0 && done <= 0 && !x.today && !x.typed) continue; // nothing has reached this department on it
        const caps = o.onHold ? { add: 0, sub: 0 } : capsFor({ required: o.required, ...c, eligible: true, paintExempt: isPaintExempt(item) }, dept);
        rows.push({
          mo: o.mo, received, done, waiting: caps.add, takeBack: caps.sub, today: x.today ?? 0, typed: x.typed ?? 0,
          onHold: o.onHold, urgent: o.urgent, ...waitOf(caps.add, x),
        });
      }
      if (rows.length === 0) continue;
      const line = lineOf(`${bom}|${item}`, bom, item, ITEM_NAME[item], members.find((m) => m.description)?.description ?? "", rows);
      if (listed(line)) out.push(line);
    }
  }
  return sortLines(out);
}

// ------------------------------------------------- the first stage's lines

/** What the weekly plans ask of Fabrication on one order's component by
 *  today: the pieces still to cut, and the day the oldest of them was due. */
export interface FabAsk { need: number; dueISO: string }

/**
 * What the weekly plans ask of Fabrication by `todayISO`, "mo|item" → the
 * pieces still to cut. `weeks` are the plans that list an open order, each
 * as its days, as the weekly Plan Tracker reads them — so a piece counts once
 * (the earlier week first) and the figures are the ones that screen shows.
 * A day's promise is Fabrication's `lead` days before its delivery: the ones
 * due today are the day's plan, the ones whose day has passed are backlog,
 * and the ones not due yet are left out.
 */
export function fabAsks(weeks: readonly (readonly WeeklyPlanDay[])[], todayISO: string, lead: number): Map<string, FabAsk> {
  const out = new Map<string, FabAsk>();
  for (const days of weeks) {
    for (const d of days) {
      const dueISO = addDaysISO(d.iso, -lead);
      if (dueISO > todayISO) continue;
      const add = (items: Partial<Record<Item, WeeklyPlanCell>>) => {
        for (const it of ITEMS) {
          const c = items[it];
          // a cell records on its one order; a project on several has a row per order
          if (!c || c.mos.length !== 1) continue;
          const need = owedOf(c) - c.cut;
          if (need <= 0) continue;
          const key = `${c.mos[0]}|${it}`;
          const at = out.get(key);
          out.set(key, { need: (at?.need ?? 0) + need, dueISO: at && at.dueISO < dueISO ? at.dueISO : dueISO });
        }
      };
      for (const r of d.rows) {
        if (r.orders) for (const o of r.orders) add(o.items);
        else add(r.items);
      }
    }
  }
  return out;
}

/** Fabrication's three tables, in the order the page shows them. */
export const FAB_SECTIONS = ["today", "backlog", "other"] as const;
export type FabSection = (typeof FAB_SECTIONS)[number];
export const FAB_SECTION_LABEL: Record<FabSection, string> = {
  today: "Due today",
  backlog: "Backlog",
  other: "Not scheduled — the rest of the open orders",
};

/**
 * Fabrication's lines: per BOM and component, the open orders the weekly
 * plans ask pieces of by today (`asks`, from fabAsks) — the orders' in-house
 * quantity (`received`), what is cut, what is still to cut by today and how
 * late its oldest promise is (0 = due today). A row never asks for more than its order still needs. An
 * order on hold stays in its line and takes nothing; a line recorded on
 * today (`todayOf`), or typed on earlier in the day (`typedOf`), stays for
 * the day, to be corrected. An earlier day's figure is corrected on the
 * Daily log.
 *
 * The lines stand in three tables (`section`): what is due today, the
 * backlog (due on an earlier day), and what is left of every open order no
 * plan asks for by today — cut ahead of its plan, or never planned — up to
 * what its order still needs. The Plan Tracker only reads, so that third
 * table is where work done ahead of the plan is recorded.
 */
export function floorFabLines(
  orders: readonly FloorOrder[], asks: ReadonlyMap<string, FabAsk>, todayISO: string,
  todayOf: (mo: string, item: Item) => number = () => 0, typedOf: (mo: string, item: Item) => number = () => 0,
): FloorLine[] {
  const byBom = new Map<string, FloorOrder[]>();
  for (const o of orders) (byBom.get(o.bom) ?? byBom.set(o.bom, []).get(o.bom)!).push(o);
  const out: FloorLine[] = [];
  for (const [bom, members] of byBom) {
    for (const item of ITEMS) {
      const rows: Record<FabSection, FloorRow[]> = { today: [], backlog: [], other: [] };
      for (const o of members) {
        const c = o.items[item];
        if (!c || !c.needed) continue;
        const ask = asks.get(`${o.mo}|${item}`);
        const today = todayOf(o.mo, item);
        const typed = typedOf(o.mo, item);
        const room = capsFor({ required: o.required, ...c, eligible: true, paintExempt: isPaintExempt(item) }, "Cut");
        const owed = Math.min(ask?.need ?? 0, room.add);
        const touched = today !== 0 || typed !== 0;
        if (ask && (owed > 0 || touched)) {
          // asked of it by today: due today, or due on an earlier day (backlog)
          const waiting = o.onHold ? 0 : owed;
          rows[ask.dueISO < todayISO ? "backlog" : "today"].push({
            // the order's in-house quantity; one with no quantity reads what is cut and still due
            mo: o.mo, received: c.cut + (Number.isFinite(room.add) ? room.add : waiting), done: c.cut, waiting, takeBack: o.onHold ? 0 : room.sub, today, typed,
            // an order with no quantity takes any number (Infinity), as on the Plan Tracker
            ...(!o.onHold && room.add > waiting ? { room: room.add } : {}),
            onHold: o.onHold, urgent: o.urgent,
            ...waitOf(waiting, { sinceISO: ask.dueISO, ageDays: Math.max(0, daysBetweenISO(ask.dueISO, todayISO)) }),
          });
          continue;
        }
        // no plan asks it by today: what is left of the order, cut ahead or never planned
        const left = Number.isFinite(room.add) ? room.add : 0;
        if (left <= 0 && !touched) continue;
        const waiting = o.onHold ? 0 : left;
        rows.other.push({
          mo: o.mo, received: c.cut + left, done: c.cut, waiting, takeBack: o.onHold ? 0 : room.sub, today, typed,
          onHold: o.onHold, urgent: o.urgent, ...waitOf(waiting, NO_EXTRA),
        });
      }
      const description = members.find((m) => m.description)?.description ?? "";
      for (const section of FAB_SECTIONS) {
        if (rows[section].length === 0) continue;
        const line = { ...lineOf(section === "today" ? `${bom}|${item}` : `${bom}|${item}|${section}`, bom, item, ITEM_NAME[item], description, rows[section]), section };
        if (!line.finished) out.push(line);
      }
    }
  }
  return sortLines(out);
}

/** One panel order, as the LV Plan Tracker reads it. */
export interface FloorLvOrder {
  mo: string;
  bom: string;
  description: string;
  urgent: boolean;
  onHold: boolean;
  state: LvState;
  kind: MbKind | null;
  parts: readonly MbPartState[] | null;
}

/**
 * A panel stage's lines: every open order the stage before has fed — on
 * punching, every open order the plan asks for — an order made part by part
 * once per part, each worked and recorded on its own. On punching a part
 * pressed after its punch (the box, the bottom cover) has two lines: its
 * punch, and its press, which takes what is punched. `extra` is asked per
 * ledger item (the panel's, or a part's) and step, with the unit's own
 * position — a pressed part is fed by its press.
 */
export function floorLvLines(orders: readonly FloorLvOrder[], stage: LvFloorStage, extra: (mo: string, item: string, state: LvState, step: LvMakeStep) => FloorExtra = () => NO_EXTRA): FloorLine[] {
  const out: FloorLine[] = [];
  for (const o of orders) {
    const units: { item: string; state: LvState }[] = o.parts?.length ? o.parts.map((p) => ({ item: p.item, state: p.state })) : [{ item: LV_ITEM, state: o.state }];
    for (const u of units) {
      const steps: LvMakeStep[] = stage === "Punching" && u.state.punched !== undefined ? [stage, LV_PRESS] : [stage];
      for (const step of steps) {
        const x = extra(o.mo, u.item, u.state, step);
        const takeBack = o.onHold ? 0 : lvCaps(u.state, step).sub;
        const waiting = o.onHold ? 0 : lvWaiting(u.state, step);
        const row: FloorRow = {
          mo: o.mo, received: lvFed(u.state, step), done: lvStepOf(u.state, step),
          waiting, takeBack, today: x.today ?? 0, typed: x.typed ?? 0,
          onHold: o.onHold, urgent: o.urgent, ...waitOf(waiting, x),
        };
        const label = lvItemLabelCounted(u.item, o.kind);
        const line = step === stage
          ? lineOf(`${o.mo}|${u.item}`, o.bom, u.item, label, o.description, [row])
          : { ...lineOf(`${o.mo}|${u.item}|${step}`, o.bom, u.item, `${label} · ${LV_STAGE_LABEL[step]}`, o.description, [row]), step };
        if (listed(line)) out.push(line);
      }
    }
  }
  return sortLines(out);
}

// --------------------------------------------------------------- filters

/** The waits the bar's filter offers: a line that has stood at least so many days. */
export const FLOOR_WAIT_STEPS = [1, 3, 7, 14, 30] as const;
/** A wait in words: "1 day", "6 days". */
export const daysWords = (days: number) => `${days} day${days === 1 ? "" : "s"}`;
/** One of the filter's waits as it names it: "7+ days". */
export const floorWaitStepLabel = (days: number) => `${days}+ day${days === 1 ? "" : "s"}`;

export { FLOOR_WAIT_LATE, FLOOR_WAIT_MARKED, floorWaitTone } from "./waitTone";

/** What the Floor page's bar narrows its lines by — each one off when empty / false. */
export interface FloorFilter {
  /** Free text: the BOM, an MO, the component or part, the rating or product. */
  q?: string;
  /** The component or part, as the line names it (itemLabel). */
  part?: string;
  /** The order's own words (description): the rating, or the panel's product. */
  description?: string;
  /** Waited at least this many days. */
  minWait?: number;
  urgent?: boolean;
  /** Has an order on hold. */
  held?: boolean;
  /** Something was recorded on it today — on the shift being recorded now, or typed earlier in the day. */
  today?: boolean;
}

/** Whether something was recorded on a line today: on the day and shift being
 *  recorded now, or typed earlier in the day on a shift that has since closed. */
export const floorRecordedToday = (l: { today: number; typed: number }) => l.today !== 0 || l.typed !== 0;

/** Whether a line passes the bar's filters — every one that is on. */
export function floorLineMatches(l: FloorLine, f: FloorFilter): boolean {
  if (f.part && l.itemLabel !== f.part) return false;
  if (f.description && l.description !== f.description) return false;
  if (f.minWait && (l.ageDays ?? -1) < f.minWait) return false;
  if (f.urgent && !l.urgent) return false;
  if (f.held && l.held <= 0) return false;
  if (f.today && !floorRecordedToday(l)) return false;
  const t = f.q?.trim().toLowerCase();
  if (!t) return true;
  return [l.bom, l.item, l.itemLabel, l.description, ...l.rows.map((r) => r.mo)].some((s) => s.toLowerCase().includes(t));
}

// ----------------------------------------------------------- item cards

/** What the lines of one component (a panel's part) add up to — its card over the list. */
export interface FloorItemTotal {
  /** The component or part as its lines name it (itemLabel) — the value its card filters by. */
  part: string;
  /** Its ledger item — a transformer component's code (TN, CF, …). */
  item: string;
  /** The lines counted, and the pieces waiting on them. */
  lines: number;
  waiting: number;
  /** The longest wait among them, or null — nothing waits, or no wait is known. */
  ageDays: number | null;
}

/** The longest of two waits — a wait not known never hides one that is. */
const longer = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));

/**
 * A card per component: what waits on its lines, how many they are and the
 * longest wait among them. Every component of `lines` (the day's list) keeps
 * its card, in the components' own order (a panel's parts by name); the
 * figures are those of `counted` — the lines the bar's other filters leave —
 * so a card narrowed to nothing reads 0 and stays where it was.
 */
export function floorItemTotals(lines: readonly FloorLine[], counted: readonly FloorLine[] = lines): FloorItemTotal[] {
  const out = new Map<string, FloorItemTotal>();
  for (const l of lines) if (!out.has(l.itemLabel)) out.set(l.itemLabel, { part: l.itemLabel, item: l.item, lines: 0, waiting: 0, ageDays: null });
  for (const l of counted) {
    const t = out.get(l.itemLabel);
    if (!t) continue;
    t.lines += 1;
    t.waiting += l.waiting;
    t.ageDays = longer(t.ageDays, l.ageDays);
  }
  const rank = (t: FloorItemTotal) => { const i = (ITEMS as readonly string[]).indexOf(t.item); return i < 0 ? ITEMS.length : i; };
  return [...out.values()].sort((a, b) => rank(a) - rank(b) || a.part.localeCompare(b.part, "en", { numeric: true }));
}

/** The cards' figures added up — the "all" card. */
export function floorItemsTotal(totals: readonly FloorItemTotal[]): Omit<FloorItemTotal, "part" | "item"> {
  return totals.reduce<Omit<FloorItemTotal, "part" | "item">>(
    (a, t) => ({ lines: a.lines + t.lines, waiting: a.waiting + t.waiting, ageDays: longer(a.ageDays, t.ageDays) }),
    { lines: 0, waiting: 0, ageDays: null },
  );
}

// ------------------------------------------------------------- recording

/** What a figure typed on a line means: pieces done now. It is always typed —
 *  a blank box records nothing, so a stray click never records a whole line;
 *  a minus takes back pieces recorded by mistake. */
export type FloorTyped = { ok: true; delta: number } | { ok: false; error: string };

/** Read the figure typed on a line (or one of its rows) against its room.
 *  `first` is the line's first stage (Fabrication): what waits is what the
 *  weekly plan asks by today, and more than that is cut ahead of the plan —
 *  in the Not scheduled table; there (`"ahead"`) what waits is what is left
 *  of the order. */
export function floorTyped(raw: string, at: { waiting: number; takeBack: number }, what = "pieces", first: boolean | "ahead" = false): FloorTyped {
  const text = raw.trim();
  if (text === "") {
    return { ok: false, error: at.waiting > 0 ? `Type the ${what} done (up to ${at.waiting}), then ✓.` : `Nothing ${first ? "is due" : "waits"} here — type a minus to take ${what} back.` };
  }
  const n = Number(text);
  if (!Number.isInteger(n) || n === 0) return { ok: false, error: `Enter a whole number of ${what} — a minus takes back ${what} recorded by mistake.` };
  if (n > at.waiting) {
    if (first === "ahead") return { ok: false, error: at.waiting > 0 ? `Only ${at.waiting} are left of the order${at.waiting === 1 ? "" : "s"} to cut.` : "Nothing is left of the order to cut." };
    if (first) return { ok: false, error: `${at.waiting > 0 ? `Only ${at.waiting} are due here by today` : "Nothing is due here by today"} — ${what} cut ahead of the weekly plan are recorded in the Not scheduled table.` };
    return { ok: false, error: at.waiting > 0 ? `Only ${at.waiting} wait here — the department before has handed over no more.` : "Nothing waits here — the department before has handed over no more." };
  }
  if (-n > at.takeBack) return { ok: false, error: at.takeBack > 0 ? `Only ${at.takeBack} can be taken back — the rest already went on to the next department.` : "Nothing can be taken back — it already went on to the next department." };
  return { ok: true, delta: n };
}

/** Which of a transformer line's orders a figure lands on, in words — the
 *  tracker's own spread (the weekly plans' MOs first, oldest week first,
 *  then the fill order; a minus off the last first). `weekNeeds` holds what
 *  each weekly plan still asks at this stage, "mo|item" → pieces. Empty when
 *  the line is one order. */
export function floorSpreadWords(line: FloorLine, delta: number, weekNeeds: readonly Record<string, number>[] = []): string {
  if (line.rows.length < 2 || delta === 0) return "";
  const members: GroupMember[] = line.rows.map((r) => ({ mo: r.mo, capAdd: r.room ?? r.waiting, capSub: r.takeBack }));
  const needs = weekNeeds.map((w) => new Map(line.rows.map((r) => [r.mo, w[`${r.mo}|${line.item}`] ?? 0])));
  return spreadWords(spreadWeeksFirst(members, needs, delta));
}
