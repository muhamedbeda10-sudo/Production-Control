// A reminder from one Floor page to a department before it.
//
// A department records on what the one before it handed over — so pieces
// that stand on its floor while the department before forgot to record them
// are on none of its lines, and it cannot record them either. From its Floor
// page it then reminds that department: the BOM, the component (the panels:
// the order and its part), how many pieces it holds, and a note. Everyone who
// records at the department reminded is shown the reminder in a popup, on
// whatever page they are, until it is settled:
//
//   recorded   the department reminded has recorded that many more on it —
//              read off the ledger, so no one has to tick anything;
//   dismissed  someone there says it is not theirs to record, with the reason
//              (the sender is told);
//   cancelled  the sender's department takes it back.
//
// Pure — the rows come from lib/server/floorReminders.ts.

import { DEPTS, ITEMS, ITEM_NAME, applicableItems, deptLabel, isItem, stageItemError, type ItemRuleFields } from "./constants";
import { isOnHold } from "./hold";
import { LV_ITEM, LV_PRESS, LV_STAGES, LV_STAGE_LABEL, lvStageOf, type LvChainStage, type LvState, type LvStep } from "./lv";
import { hrefWithLine } from "./lines";
import { isLvItem, isPressItem, lvItemLabel, lvLedgerKeys, type MbKind, type MbPartState } from "./meterBox";
import { deptPermKey, ledgerPermKey } from "./permissions";
import { inHouseCeiling } from "./planPromises";
import { tabForPath } from "./tabs";
import { shownStageTotal } from "./trackerEdit";

export type ReminderLine = "TR" | "LV";
export const isReminderLine = (s: string): s is ReminderLine => s === "TR" || s === "LV";

export type ReminderStatus = "open" | "recorded" | "dismissed" | "cancelled";

/** What a close of a reminder that is no longer open answers. */
export const REMINDER_GONE = "That reminder is already settled — refresh the page.";

export const REMINDER_NOTE_MAX = 300;
export const REMINDER_QTY_MAX = 100_000;
/** The reminders one department may have open to another at once. */
export const REMINDER_OPEN_MAX = 50;
/** The reminders one person may send in an hour — each one reaches phones. */
export const REMINDER_HOURLY_MAX = 30;

/** A line's departments, in the order a piece passes them. */
const chainOf = (line: ReminderLine): readonly string[] => (line === "LV" ? LV_STAGES : DEPTS);

/** The departments a Floor page can remind: every one before it on its line,
 *  the nearest first — the one that hands it its lines, then the ones behind
 *  that (a piece no department recorded is the first one's to record). */
export function reminderTargets(line: ReminderLine, fromDept: string): string[] {
  const chain = chainOf(line);
  const at = chain.indexOf(fromDept);
  return at <= 0 ? [] : chain.slice(0, at).reverse();
}

/** The departments that can be reminded at all: every one with a department after it. */
export function reminderReceivers(line: ReminderLine): string[] {
  return chainOf(line).slice(0, -1);
}

export function isReminderPair(line: ReminderLine, fromDept: string, toDept: string): boolean {
  return reminderTargets(line, fromDept).includes(toDept);
}

/** A department's name as its Floor page says it. */
export function reminderDeptLabel(line: ReminderLine, dept: string): string {
  return line === "LV" ? `LV ${LV_STAGE_LABEL[dept as LvStep] ?? dept}` : deptLabel(dept);
}

/** The key that records a department — what sends a reminder from its page,
 *  and what receives the ones sent to it. */
export function reminderPermKey(line: ReminderLine, dept: string): string {
  return line === "LV" ? ledgerPermKey(dept, LV_ITEM) : deptPermKey(dept);
}

/** A department's Floor page — where a reminder is sent from, and where the
 *  reminders waiting on a department are listed. (The panels' Painting shares
 *  its path with the transformers': the line rides on the address.) */
export function reminderHref(line: ReminderLine, dept: string): string {
  return hrefWithLine(reminderPath(dept), line);
}

/** That page's path alone, as the server redraws it. */
export const reminderPath = (dept: string): string => `/worklist/${dept.toLowerCase()}`;

/** That page's screen in the tab catalogue (lib/domain/tabs.ts) — what is
 *  hidden from a person who does not see the page; null for no such page. */
export function reminderTab(line: ReminderLine, dept: string): string | null {
  return tabForPath(reminderPath(dept), line)?.id ?? null;
}

/** Where a department records what a reminder asks for: its Floor page, and
 *  the Plan Tracker for a line's first stage — the panels' Punching is typed
 *  there alone, and Fabrication's page lists only what the weekly plans ask of
 *  it by today. The first is where the reminder's message opens. */
export function reminderRecordLinks(line: ReminderLine, toDept: string): { label: string; href: string }[] {
  const floor = { label: `Floor → ${reminderDeptLabel(line, toDept)}`, href: reminderHref(line, toDept) };
  const tracker = { label: line === "LV" ? "LV Plan Tracker" : "Plan Tracker", href: hrefWithLine("/tracker", line) };
  if (chainOf(line)[0] !== toDept) return [floor];
  return line === "LV" ? [tracker] : [floor, tracker];
}

/** What a reminder's item reads as: "Tank", "Panel", "DM Box assy". */
export function reminderItemLabel(line: ReminderLine, item: string, kind: MbKind | null = null): string {
  return line === "LV" ? lvItemLabel(item, kind) : isItem(item) ? ITEM_NAME[item] : item;
}

/** Why a department cannot hold this item for another to record, or null. */
export function reminderItemError(line: ReminderLine, fromDept: string, toDept: string, item: string): string | null {
  if (line === "LV") return isLvItem(item) ? null : "Pick the panel or one of its parts.";
  if (!isItem(item)) return "Pick a component.";
  // the core frame is never painted: Painting holds none of it
  return stageItemError(fromDept, item) ?? stageItemError(toDept, item);
}

/** The ledger records — item and department — that make up what a department
 *  has recorded on a reminder's item, and what a record's quantity counts for
 *  on it (`times`): a transformer component's own; a panel's as its tracker
 *  reads it (a whole-box record counts for each part, as many pieces as one
 *  box takes of it, and a part pressed after its punch is through punching
 *  once pressed). */
export function reminderLedgerKeys(line: ReminderLine, toDept: string, item: string): [item: string, dept: string, times: number][] {
  if (line === "TR") return [[item, toDept, 1]];
  const step = (toDept === "Punching" && isPressItem(item) ? LV_PRESS : toDept) as LvStep;
  return lvLedgerKeys(item, step);
}

/** What a department has still not recorded of an order's item: its in-house
 *  quantity less what it recorded — never under nothing. Null for an order
 *  with no quantity, which has no ceiling; an item made wholly outside
 *  (`inHouse` 0 of an order that has a quantity) has nothing left. */
export function reminderMissing(planQty: number, inHouse: number, done: number): number | null {
  return planQty > 0 ? Math.max(0, inHouse - done) : null;
}

/** Whether two reminders to one department are about the same pieces: the
 *  same BOM and item, and the same order — or one of them names none, so
 *  stands for every order of the BOM. Two such reminders would both be
 *  settled by the one record, so only one may wait at a time. */
export function remindersOverlap(a: { bom: string; item: string; mo: string | null }, b: { bom: string; item: string; mo: string | null }): boolean {
  return a.bom === b.bom && a.item === b.item && (a.mo === null || b.mo === null || a.mo === b.mo);
}

/** Why a reminder for `qty` pieces cannot be sent, or null. `missing` is what
 *  the department reminded has still not recorded of the order(s) — null for
 *  an order with no quantity, which has no ceiling. */
export function reminderQtyError(qty: number, missing: number | null, toLabel: string): string | null {
  if (!Number.isInteger(qty) || qty <= 0) return "Enter a whole number of pieces, 1 or more.";
  if (qty > REMINDER_QTY_MAX) return `At most ${REMINDER_QTY_MAX.toLocaleString("en-US")} pieces.`;
  if (missing === null) return null;
  if (missing <= 0) return `${toLabel} has already recorded every piece of it — nothing is left for it to record.`;
  if (qty > missing) return `${toLabel} has only ${missing} left to record on it — a reminder cannot ask for ${qty}.`;
  return null;
}

/** Whether the department reminded has recorded what was asked: `qty` more
 *  than it had when the reminder was sent. */
export function reminderSettled(r: { qty: number; baseDone: number }, doneNow: number): boolean {
  return doneNow - r.baseDone >= r.qty;
}

/** How much of a reminder the department has recorded since it was sent. */
export function reminderProgress(r: { qty: number; baseDone: number }, doneNow: number): number {
  return Math.max(0, Math.min(r.qty, doneNow - r.baseDone));
}

/** A reminder as the screens and the messages read it. */
export interface ReminderView {
  id: number;
  line: ReminderLine;
  fromDept: string;
  toDept: string;
  bom: string;
  mo: string | null;
  item: string;
  /** The item in words (reminderItemLabel). */
  itemLabel: string;
  qty: number;
  /** Recorded by the department reminded since it was sent (0…qty). */
  recorded: number;
  note: string;
  status: ReminderStatus;
  byName: string;
  /** Who sent it (the account), or null once the account is gone. */
  byId: number | null;
  atISO: string;
  closedAtISO: string | null;
  closedByName: string | null;
  closeNote: string;
}

/** What a reminder is about: "5 × Tank of 123-A (SF01/MO/1)". */
export function reminderWhat(r: Pick<ReminderView, "qty" | "itemLabel" | "bom" | "mo">): string {
  return `${r.qty} × ${r.itemLabel} of ${r.bom}${r.mo ? ` (${r.mo})` : ""}`;
}

/** The head of the message a reminder sends: what to record, and where. */
export function reminderTitle(r: Pick<ReminderView, "line" | "toDept" | "qty" | "itemLabel" | "bom" | "mo">): string {
  return `Record ${reminderWhat(r)} at ${reminderDeptLabel(r.line, r.toDept)}`;
}

/** The whole reminder in a sentence. */
export function reminderSentence(r: Pick<ReminderView, "line" | "fromDept" | "toDept" | "qty" | "itemLabel" | "bom" | "mo">): string {
  return `${reminderDeptLabel(r.line, r.fromDept)} holds ${reminderWhat(r)} that ${reminderDeptLabel(r.line, r.toDept)} has not recorded.`;
}

/** How a settled reminder ended, in words. */
export function reminderOutcome(r: Pick<ReminderView, "line" | "toDept" | "status" | "closedByName" | "closeNote">): string {
  const to = reminderDeptLabel(r.line, r.toDept);
  switch (r.status) {
    case "recorded": return `${to} recorded it`;
    case "dismissed": return `${r.closedByName ?? to} dismissed it${r.closeNote ? `: ${r.closeNote}` : ""}`;
    case "cancelled": return `Taken back${r.closedByName ? ` by ${r.closedByName}` : ""}`;
    default: return `Waiting on ${to}`;
  }
}

/** The key a reminder is remembered by as shown to a person (the popup opens
 *  by itself only for the ones not shown yet). */
export const reminderKey = (id: number) => `r:${id}`;

// ------------------------------------------------- what can be reminded of

/** One order a reminder can name, with what the department reminded has
 *  still not recorded on it (null: the order has no quantity — no ceiling). */
export interface ReminderOptionMo {
  mo: string;
  missing: number | null;
}

/** One item of a BOM (the panels: of an order) a reminder can be about. */
export interface ReminderOptionItem {
  item: string;
  label: string;
  /** What the department reminded has still not recorded, over its orders. */
  missing: number | null;
  mos: ReminderOptionMo[];
}

/** What the reminder's form picks from first: a BOM — on the panels an order. */
export interface ReminderOption {
  /** The value picked: the BOM; on the panels the MO. */
  key: string;
  bom: string;
  /** The order's own words: kVA and rating, or the panel's product and customer. */
  description: string;
  items: ReminderOptionItem[];
}

/** A transformer order as a reminder's choices read it. */
export type ReminderTrOrder = ItemRuleFields & {
  mo: string;
  planQty: number;
  status: string;
  holdAt: Date | string | null;
  ospCF?: number | null;
  ospTC?: number | null;
  ospTN?: number | null;
  ospCB?: number | null;
};

/** An order a reminder can be about: open, and not on hold — an order on hold takes no record. */
export const reminderTakesRecords = (o: { status: string; holdAt: Date | string | null }): boolean => o.status === "open" && !isOnHold(o);

/**
 * One BOM's orders as a reminder's choice: per component a department can
 * hold for `toDept`, the orders that need it and what `toDept` has still not
 * recorded on each — the order's in-house quantity (the outsourced share is
 * never made here) less its recorded total, as the Plan Tracker reads it.
 * `done` is `toDept`'s ledger, "mo|item" → pieces. Null when nothing is left
 * to record on any open order of the BOM.
 */
export function reminderTrOption(bom: string, orders: readonly ReminderTrOrder[], done: ReadonlyMap<string, number>, fromDept: string, toDept: string): ReminderOption | null {
  const open = orders.filter(reminderTakesRecords).map((o) => ({ o, needs: new Set<string>(applicableItems(o)) }));
  const items: ReminderOptionItem[] = [];
  for (const item of ITEMS) {
    if (reminderItemError("TR", fromDept, toDept, item)) continue;
    const mos = open
      .filter((x) => x.needs.has(item))
      .map(({ o }) => ({ mo: o.mo, missing: reminderMissing(o.planQty, inHouseCeiling(o, item), shownStageTotal(done.get(`${o.mo}|${item}`) ?? 0, o.planQty)) }))
      .filter((m) => m.missing !== 0);
    if (mos.length > 0) items.push({ item, label: reminderItemLabel("TR", item), missing: missingSum(mos.map((m) => m.missing)), mos });
  }
  if (items.length === 0) return null;
  const named = open.find((x) => x.o.kva || x.o.rating)?.o;
  return { key: bom, bom, description: [named?.kva, named?.rating].filter(Boolean).join(" · "), items };
}

/** A panel order as a reminder's choices read it (the LV tracker's row). */
export interface ReminderLvOrder {
  mo: string;
  bom: string;
  product: string | null;
  customer: string | null;
  status: string;
  hold: { onHold: boolean };
  state: LvState;
  mbKind: MbKind | null;
  parts: readonly MbPartState[] | null;
}

/** One panel order as a reminder's choice: the panel — or, made part by part,
 *  each part — with what `toDept` has still not taken it through. Null when
 *  the order is closed or on hold, or nothing is left. */
export function reminderLvOption(r: ReminderLvOrder, toDept: string): ReminderOption | null {
  if (r.status !== "open" || r.hold.onHold) return null;
  const units = r.parts?.length ? r.parts.map((p) => ({ item: p.item, state: p.state })) : [{ item: LV_ITEM, state: r.state }];
  const items = units
    .map((u) => ({ item: u.item, label: reminderItemLabel("LV", u.item, r.mbKind), missing: reminderMissing(u.state.required, u.state.required, lvStageOf(u.state, toDept as LvChainStage)) }))
    .filter((u) => u.missing !== 0)
    .map((u) => ({ ...u, mos: [{ mo: r.mo, missing: u.missing }] }));
  return items.length > 0 ? { key: r.mo, bom: r.bom, description: [r.product, r.customer].filter(Boolean).join(" · "), items } : null;
}

/** What the department reminded has left on a choice's item: on the order
 *  named, else over all its orders (null: no ceiling). Undefined when the
 *  order named is not one of the item's. */
export function reminderLeft(unit: ReminderOptionItem, mo: string | null): number | null | undefined {
  if (!mo) return unit.missing;
  const one = unit.mos.find((m) => m.mo === mo);
  return one ? one.missing : undefined;
}

/** The choice a text typed in the form's first box names — its key (the BOM;
 *  on the panels the MO), whatever its case — and, on the transformers, a BOM
 *  found by one of its MOs, which then is the order named. */
export function pickReminderOption(options: readonly ReminderOption[], typed: string, lv: boolean): { option: ReminderOption; mo: string | null } | null {
  const t = typed.trim().toLowerCase();
  if (!t) return null;
  const byKey = options.find((o) => o.key.toLowerCase() === t);
  if (byKey) return { option: byKey, mo: lv ? byKey.key : null };
  if (lv) return null;
  for (const option of options) {
    for (const i of option.items) {
      const m = i.mos.find((x) => x.mo.toLowerCase() === t);
      if (m) return { option, mo: m.mo };
    }
  }
  return null;
}

/** What several orders have still not recorded together — no ceiling once one has none. */
export function missingSum(parts: readonly (number | null)[]): number | null {
  let sum = 0;
  for (const p of parts) {
    if (p === null) return null;
    sum += p;
  }
  return sum;
}
