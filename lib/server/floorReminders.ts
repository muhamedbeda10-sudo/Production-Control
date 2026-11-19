import "server-only";
import { cache } from "react";
import type { FloorReminder, Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  REMINDER_GONE, REMINDER_HOURLY_MAX, REMINDER_NOTE_MAX, REMINDER_OPEN_MAX, isReminderPair, reminderDeptLabel, reminderItemError, reminderItemLabel, reminderLedgerKeys,
  reminderLeft, reminderLvOption, reminderPermKey, reminderProgress, reminderQtyError, reminderReceivers, reminderRecordLinks, reminderSentence, reminderSettled,
  reminderTitle, reminderTrOption, reminderWhat, remindersOverlap,
  type ReminderLine, type ReminderOption, type ReminderStatus, type ReminderView,
} from "@/lib/domain/floorReminder";
import { parsePerms } from "@/lib/domain/permissions";
import { hasPerm } from "./auth";
import { deliverToInbox } from "./inbox";
import { ledgerItemWhere } from "./line";
import { getLvTracker } from "./lvTracker";

// The Floor's reminders (lib/domain/floorReminder.ts): a department holds
// pieces the one before it forgot to record, and says so from its Floor page.
// The row is the reminder; a message in the inbox of everyone who records at
// the department reminded carries it to their devices and is what tells an
// open page there is news — the reminders' own popup shows it. Whether the
// department has since recorded what was asked is read off the ledger each
// time the open reminders are listed, so a reminder settles by itself
// whichever screen the record was made on.

/** The orders a reminder stands for: the one it names, or every order of its BOM on its line. */
type Scope = { line: ReminderLine; toDept: string; item: string; mos: readonly string[] };

/** What a department has recorded on each scope, raw off the ledger — one query for all of them. */
async function recordedOn(scopes: readonly Scope[]): Promise<number[]> {
  const wanted = scopes.filter((s) => s.mos.length > 0);
  if (wanted.length === 0) return scopes.map(() => 0);
  const sums = await prisma.handoverEntry.groupBy({
    by: ["mo", "item", "dept"],
    where: { OR: wanted.flatMap((s) => reminderLedgerKeys(s.line, s.toDept, s.item).map(([item, dept]) => ({ mo: { in: [...s.mos] }, item, dept }))) },
    _sum: { qty: true },
  });
  const at = new Map<string, number>();
  for (const s of sums) if (s.mo) at.set(`${s.mo}|${s.item}|${s.dept}`, s._sum.qty ?? 0);
  return scopes.map((s) => {
    let total = 0;
    for (const [item, dept, times] of reminderLedgerKeys(s.line, s.toDept, s.item)) for (const mo of s.mos) total += (at.get(`${mo}|${item}|${dept}`) ?? 0) * times;
    return total;
  });
}

/** Each reminder's orders: its own, or every order of its BOM on its line. */
async function scopesOf(rows: readonly Pick<FloorReminder, "line" | "toDept" | "item" | "bom" | "mo">[]): Promise<Scope[]> {
  const byBom = rows.filter((r) => !r.mo);
  const orders = byBom.length === 0 ? [] : await prisma.masterOrder.findMany({
    where: { OR: [...new Set(byBom.map((r) => `${r.line}|${r.bom}`))].map((k) => ({ line: k.slice(0, 2), bom: k.slice(3) })) },
    select: { line: true, bom: true, mo: true },
  });
  return rows.map((r) => ({
    line: r.line as ReminderLine, toDept: r.toDept, item: r.item,
    mos: r.mo ? [r.mo] : orders.filter((o) => o.line === r.line && o.bom === r.bom).map((o) => o.mo),
  }));
}

function viewOf(r: FloorReminder, doneNow: number): ReminderView {
  const line = r.line as ReminderLine;
  return {
    id: r.id, line, fromDept: r.fromDept, toDept: r.toDept, bom: r.bom, mo: r.mo, item: r.item, itemLabel: reminderItemLabel(line, r.item),
    qty: r.qty, recorded: r.status === "recorded" ? r.qty : reminderProgress(r, doneNow), note: r.note, status: r.status as ReminderStatus,
    byName: r.createdByName, byId: r.createdById,
    atISO: r.createdAt.toISOString(), closedAtISO: r.closedAt?.toISOString() ?? null, closedByName: r.closedByName, closeNote: r.closeNote,
  };
}

/**
 * Settle open reminders — and read their messages, in the one transaction:
 * nothing is left to do about a settled reminder. Only the ones still open
 * are touched; how many were.
 */
async function settle(ids: readonly number[], data: Pick<Prisma.FloorReminderUpdateManyMutationInput, "status" | "closedByName" | "closeNote">): Promise<number> {
  if (ids.length === 0) return 0;
  const at = new Date();
  return prisma.$transaction(async (tx) => {
    const done = await tx.floorReminder.updateMany({ where: { id: { in: [...ids] }, status: "open" }, data: { ...data, closedAt: at } });
    if (done.count > 0) await tx.aiInboxItem.updateMany({ where: { reminderId: { in: [...ids] }, readAt: null }, data: { readAt: at } });
    return done.count;
  });
}

/**
 * The reminders as their readers see them. The open ones are checked against
 * the ledger first: one whose department has recorded what was asked is
 * settled here (`recorded`), whoever happens to look — so it leaves every
 * popup by itself.
 */
async function settled(rows: FloorReminder[]): Promise<ReminderView[]> {
  const open = rows.filter((r) => r.status === "open");
  const done = new Map<number, number>();
  if (open.length > 0) {
    const sums = await recordedOn(await scopesOf(open));
    open.forEach((r, i) => done.set(r.id, sums[i]));
  }
  const now = new Date();
  const closing = open.filter((r) => reminderSettled(r, done.get(r.id) ?? 0)).map((r) => r.id);
  await settle(closing, { status: "recorded" });
  const closed = new Set(closing);
  return rows.map((r) => viewOf(closed.has(r.id) ? { ...r, status: "recorded", closedAt: now } : r, done.get(r.id) ?? 0));
}

/** The departments whose reminders a person may see and dismiss: the ones they record at. */
export function receivingDepts(user: User): { line: ReminderLine; dept: string }[] {
  return (["TR", "LV"] as const).flatMap((line) => reminderReceivers(line).filter((dept) => hasPerm(user, reminderPermKey(line, dept))).map((dept) => ({ line, dept })));
}

/** The open reminders waiting on the departments a person records at, the
 *  oldest first. Read once a request: the bar on every page and a Floor page's
 *  own count share it. */
export const openRemindersFor = cache(async (user: User): Promise<ReminderView[]> => {
  const depts = receivingDepts(user);
  if (depts.length === 0) return [];
  const rows = await prisma.floorReminder.findMany({
    where: { status: "open", OR: depts.map((d) => ({ line: d.line, toDept: d.dept })) },
    orderBy: { id: "asc" }, take: 500,
  });
  return (await settled(rows)).filter((r) => r.status === "open");
});

/** Never throws — the bar on every page reads it. */
export async function openRemindersSafe(user: User): Promise<ReminderView[]> {
  try {
    return await openRemindersFor(user);
  } catch (e) {
    console.error("floor reminders: could not read the open ones", e);
    return [];
  }
}

/** How long a settled reminder stays on its sender's list, to read how it ended. */
const SENT_KEPT_MS = 24 * 3_600_000;

/** What a department has sent: the reminders still waiting, then the ones settled in the last day. */
export async function sentReminders(line: ReminderLine, fromDept: string): Promise<ReminderView[]> {
  const rows = await prisma.floorReminder.findMany({
    where: { line, fromDept, OR: [{ status: "open" }, { closedAt: { gte: new Date(Date.now() - SENT_KEPT_MS) } }] },
    orderBy: { id: "desc" }, take: 100,
  });
  const views = await settled(rows);
  return [...views.filter((r) => r.status === "open"), ...views.filter((r) => r.status !== "open")];
}

/** Every reminder still waiting, and the ones sent in the last `days` — the assistant's read. */
export async function recentReminders(days: number): Promise<ReminderView[]> {
  const rows = await prisma.floorReminder.findMany({
    where: { OR: [{ status: "open" }, { createdAt: { gte: new Date(Date.now() - days * 24 * 3_600_000) } }] },
    orderBy: { id: "desc" }, take: 200,
  });
  return settled(rows);
}

// ------------------------------------------------- what can be reminded of

/** A department's records per order and item, "mo|item" → pieces (the transformers'). */
async function trRecorded(toDept: string, mos?: readonly string[]): Promise<Map<string, number>> {
  const sums = await prisma.handoverEntry.groupBy({
    by: ["mo", "item"],
    where: { dept: toDept, ...(mos ? { mo: { in: [...mos] } } : { mo: { not: null } }), ...ledgerItemWhere("TR") },
    _sum: { qty: true },
  });
  const out = new Map<string, number>();
  for (const s of sums) if (s.mo) out.set(`${s.mo}|${s.item}`, s._sum.qty ?? 0);
  return out;
}

/** The panels' orders as a reminder's choices (reminderLvOption) — all of them, or the one named. */
async function lvOptions(toDept: string, only?: string): Promise<ReminderOption[]> {
  const rows = await getLvTracker();
  return (only ? rows.filter((r) => r.mo === only) : rows).flatMap((r) => reminderLvOption(r, toDept) ?? []);
}

/** Everything a department can remind another of: the open orders the other has not fully recorded. */
export async function reminderOptions(line: ReminderLine, fromDept: string, toDept: string): Promise<ReminderOption[]> {
  if (line === "LV") return lvOptions(toDept);
  const [orders, done] = await Promise.all([
    // the open orders alone, each BOM's in the registry's order
    prisma.masterOrder.findMany({ where: { line: "TR", status: "open" }, orderBy: { id: "asc" } }),
    trRecorded(toDept),
  ]);
  const byBom = new Map<string, typeof orders>();
  for (const o of orders) (byBom.get(o.bom) ?? byBom.set(o.bom, []).get(o.bom)!).push(o);
  return [...byBom]
    .flatMap(([bom, members]) => reminderTrOption(bom, members, done, fromDept, toDept) ?? [])
    .sort((a, b) => a.bom.localeCompare(b.bom, "en", { numeric: true }));
}

// ----------------------------------------------------------------- writing

/** A note as it is kept: one line (it is quoted in a message's Markdown, where a new line would end the quote), cut to its length. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, REMINDER_NOTE_MAX);

export interface ReminderInput {
  line: ReminderLine;
  fromDept: string;
  toDept: string;
  /** The BOM — on the panels it is read off the order. */
  bom: string;
  mo: string | null;
  item: string;
  qty: number;
  note: string;
}

export type ReminderResult = { ok: true; id: number; sentTo: number; reminder: ReminderView } | { ok: false; error: string };

/** The one choice a reminder is about, read again at the moment it is sent. */
async function optionFor(i: ReminderInput): Promise<ReminderOption | null> {
  if (i.line === "LV") return i.mo ? ((await lvOptions(i.toDept, i.mo))[0] ?? null) : null;
  const orders = await prisma.masterOrder.findMany({ where: { line: "TR", bom: i.bom, status: "open" }, orderBy: { id: "asc" } });
  if (orders.length === 0) return null;
  return reminderTrOption(i.bom, orders, await trRecorded(i.toDept, orders.map((o) => o.mo)), i.fromDept, i.toDept);
}

/** Everyone who records at a department by their own ticks. The owner holds
 *  every right without one, so is not told of every department's reminders:
 *  they read them on the department's Floor page. */
async function recorders(line: ReminderLine, dept: string, but: number): Promise<number[]> {
  const key = reminderPermKey(line, dept);
  const people = await prisma.user.findMany({ where: { active: true, isOwner: false, id: { not: but } }, select: { id: true, perms: true } });
  return people.filter((p) => parsePerms(p.perms).has(key)).map((p) => p.id);
}

export type ReminderCheck = { ok: true; bom: string; note: string; left: number | null } | { ok: false; error: string };

/**
 * Whether a reminder can be sent, without sending it: the pair of
 * departments, the item, an order the department reminded can still record
 * on, no more than is left there, and no twin already waiting. `left` is what
 * the department has still not recorded on it (null: no ceiling).
 */
export async function checkReminder(i: ReminderInput): Promise<ReminderCheck> {
  if (!isReminderPair(i.line, i.fromDept, i.toDept)) return { ok: false, error: "That department is not before this one." };
  const itemError = reminderItemError(i.line, i.fromDept, i.toDept, i.item);
  if (itemError) return { ok: false, error: itemError };
  if (i.line === "LV" && !i.mo) return { ok: false, error: "Pick the panel's order." };
  const to = reminderDeptLabel(i.line, i.toDept);
  const [option, waiting] = await Promise.all([
    optionFor(i),
    // the reminders already waiting on the department
    prisma.floorReminder.findMany({
      where: { line: i.line, toDept: i.toDept, status: "open" },
      select: { fromDept: true, bom: true, item: true, mo: true, qty: true, createdByName: true },
    }),
  ]);
  const unit = option?.items.find((x) => x.item === i.item);
  const label = reminderItemLabel(i.line, i.item);
  if (!option || !unit) return { ok: false, error: `${i.line === "LV" ? (i.mo ?? "") : i.bom} has no open ${label} left for ${to} to record — check the ${i.line === "LV" ? "order" : "BOM"} and the ${i.line === "LV" ? "part" : "component"}.` };
  const left = reminderLeft(unit, i.mo);
  if (left === undefined) return { ok: false, error: `${i.mo} has no ${label} left for ${to} to record.` };
  const qtyError = reminderQtyError(i.qty, left, to);
  if (qtyError) return { ok: false, error: qtyError };
  const bom = option.bom;

  // one about the same pieces — from this department or another — would be
  // settled by the same record, so only one waits at a time
  const twin = waiting.find((w) => remindersOverlap(w, { bom, item: i.item, mo: i.mo }));
  if (twin) {
    return { ok: false, error: `A reminder for ${reminderWhat({ qty: twin.qty, itemLabel: label, bom: twin.bom, mo: twin.mo })} already waits on ${to} (sent by ${twin.createdByName}, ${reminderDeptLabel(i.line, twin.fromDept)}) — ${twin.fromDept === i.fromDept ? "take that one back to send another" : "wait until it is settled"}.` };
  }
  const openCount = waiting.filter((w) => w.fromDept === i.fromDept).length;
  if (openCount >= REMINDER_OPEN_MAX) return { ok: false, error: `${REMINDER_OPEN_MAX} reminders already wait on ${to} — let it settle some first.` };
  return { ok: true, bom, note: oneLine(i.note), left };
}

/**
 * Send a reminder as `me`. The caller has checked that `me` records at
 * fromDept. Refused when the order is not one the department reminded can
 * still record on, when it asks for more than is left there, or when the same
 * reminder already waits (checkReminder).
 */
export async function createReminder(me: { id: number; name: string }, i: ReminderInput): Promise<ReminderResult> {
  const [check, lastHour] = await Promise.all([
    checkReminder(i),
    prisma.floorReminder.count({ where: { createdById: me.id, createdAt: { gte: new Date(Date.now() - 3_600_000) } } }),
  ]);
  if (!check.ok) return check;
  const { bom, note } = check;
  if (lastHour >= REMINDER_HOURLY_MAX) return { ok: false, error: `That is more than ${REMINDER_HOURLY_MAX} reminders in an hour — wait a while.` };

  const [baseDone] = await recordedOn(await scopesOf([{ line: i.line, toDept: i.toDept, item: i.item, bom, mo: i.mo }]));
  const row = await prisma.floorReminder.create({
    data: { line: i.line, fromDept: i.fromDept, toDept: i.toDept, bom, mo: i.mo, item: i.item, qty: i.qty, note, baseDone, createdById: me.id, createdByName: me.name },
  });
  const view = viewOf(row, baseDone);
  const href = reminderRecordLinks(i.line, i.toDept)[0].href;
  // the row is the reminder — it is on the department's popup from here on.
  // Its messages only carry it to the people's devices, so a failure there
  // never undoes it nor reports it unsent.
  let sentTo = 0;
  try {
    const people = await recorders(i.line, i.toDept, me.id);
    sentTo = (await deliverToInbox(people.map((userId) => ({
      userId, kind: "message" as const, title: reminderTitle(view),
      body: [`${reminderSentence(view)} It is on none of ${reminderDeptLabel(i.line, i.fromDept)}'s lines until it is recorded.`, note ? `> ${note}` : "", `Record it on [${reminderRecordLinks(i.line, i.toDept)[0].label}](${href}).`].filter(Boolean).join("\n\n"),
      // the reminder's message, not one the person sent by hand: it does not count against their own hour's messages
      fromName: `${me.name} — ${reminderDeptLabel(i.line, i.fromDept)}`, reminderId: row.id, url: href,
    })))).length;
  } catch (e) {
    console.error(`floor reminders: reminder ${row.id} is saved, its messages were not all delivered`, e);
  }
  return { ok: true, id: row.id, sentTo, reminder: view };
}

export type CloseResult = { ok: true; reminder: ReminderView } | { ok: false; error: string };

/** The reminder a close is about, while it is open. */
export async function openReminder(id: number): Promise<FloorReminder | null> {
  return prisma.floorReminder.findFirst({ where: { id, status: "open" } });
}

/**
 * Settle an open reminder by hand: `dismissed` by the department reminded
 * (its sender is told why), or `cancelled` by the sender's department. The
 * caller has checked the person's key for that department.
 */
export async function closeReminder(me: { id: number; name: string }, r: FloorReminder, status: "dismissed" | "cancelled", note = ""): Promise<CloseResult> {
  const closeNote = oneLine(note);
  if ((await settle([r.id], { status, closedByName: me.name, closeNote })) === 0) return { ok: false, error: REMINDER_GONE };
  const view = viewOf({ ...r, status, closedAt: new Date(), closedByName: me.name, closeNote }, r.baseDone);
  if (status === "dismissed" && r.createdById && r.createdById !== me.id) {
    const to = reminderDeptLabel(view.line, view.toDept);
    try {
      await deliverToInbox([{
        userId: r.createdById, kind: "message", title: `${to} dismissed your reminder — ${reminderWhat(view)}`,
        body: [`${me.name} at ${to} dismissed the reminder to record ${reminderWhat(view)}.`, closeNote ? `> ${closeNote}` : ""].filter(Boolean).join("\n\n"),
        fromName: `${me.name} — ${to}`,
      }]);
    } catch (e) {
      // dismissed all the same: its sender reads why on their Floor page's list
      console.error(`floor reminders: reminder ${r.id} is dismissed, its sender was not told`, e);
    }
  }
  return { ok: true, reminder: view };
}
