"use server";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { put, del } from "@vercel/blob";
import { isItem, isDept, deptLabel, applicableItems, ospOf, type Item } from "@/lib/domain/constants";
import { parseISODate, toISODate } from "@/lib/domain/dates";
import { findPlanForDate } from "@/lib/domain/findPlan";
import { getPlanWindows, getSettings } from "@/lib/server/data";
import { ChainRefused, checkOutputChain, lockOrder, lockOrders, orderHoldError, orderLockKey, recheckChainLocked, sameTotal } from "@/lib/server/outputGuard";
import { groupHoldRefusal, heldNote, holdRefusal, isOnHold } from "@/lib/domain/hold";
import { requireDeptEdit, requireAdmin, requirePerm } from "@/lib/server/auth";
import { ledgerPermKey, trackerPermKey } from "@/lib/domain/permissions";
import { DELIVERED_STAGE, UPSTREAM_OF, floorOnlyRefusal, isClosingStage, isFloorRecordDept, stageItemError } from "@/lib/domain/constants";
import { aheadInFillOrder, groupShownTotal, groupTotal, heldMembers, loadGroupMembers, memberAt, spreadGroupChange } from "@/lib/server/groupRecord";
import { outOfOrderError, outOfOrderNote, type Ahead } from "@/lib/domain/groupSpread";
import { readBase, shownStageTotal, staleTotalError, typedOnFloor } from "@/lib/domain/trackerEdit";
import { LV_PRESS, LV_STAGES, lvStageAt } from "@/lib/domain/lv";
import { isLvItem, isPressItem, pressRefusalOn } from "@/lib/domain/meterBox";
import { emitEvent } from "@/lib/server/events";
import { outputSentence } from "@/lib/domain/appEvents";
import { userMessage } from "@/lib/server/errors";
import { orderLineError } from "@/lib/server/returns";
import { takeBackRecorded } from "@/lib/server/takeBack";
import { mirrorLedgerToCloseoutLog } from "@/lib/server/closeoutMirror";
import { getDatedSlot, getRecordingSlot } from "@/lib/server/recordingSlot";
import { getStageSlot } from "@/lib/server/stageSlot";
import { getWeekPlansAsking } from "@/lib/server/weeklyPlanTracker";
import { weeklyNeedByMo, weeklyStageOfDept } from "@/lib/domain/weeklyPlanView";

export interface RecordResult {
  ok: boolean;
  error?: string;
  /** The Daily log row the recording made. */
  ledgerId?: number;
  /** The row the action made: a queue note (addQueueNote), a return
   *  (returnToUpstream). */
  id?: number;
  /** Not recorded: MOs of the same BOM come before this one in the fill
   *  order and still have room. Sent again with `outOfOrder=1` once the
   *  person confirms (useFillOrderGuard); the row then says so in its note. */
  outOfOrder?: Ahead[];
}

/** More on ONE transformer MO while an MO ahead of it in its BOM's fill
 *  order still has room: refused with the MOs ahead unless the person
 *  confirmed (`outOfOrder=1`), and then the note the row carries. */
async function fillOrderCheck(formData: FormData, bom: string, mo: string, item: string, dept: string): Promise<{ refuse: RecordResult } | { note: string | null }> {
  const ahead = await aheadInFillOrder(bom, mo, item, dept);
  if (ahead.length === 0) return { note: null };
  if (formData.get("outOfOrder") !== "1") return { refuse: { ok: false, error: outOfOrderError(bom, mo, ahead), outOfOrder: ahead } };
  return { note: outOfOrderNote(ahead) };
}



// Every screen a production record moves. /closeout is on the list because a
// painting (or shot-blast) record writes its own row on the Close-out log.
const RECORD_PATHS = ["/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/handover", "/", "/tracker", "/trace", "/closeout"];

/** What the weekly plan's minus cannot take back on its own. */

/** A total moved between the action's read and its write under the order's lock. */
const movedMeanwhile = (was: number, now: number) => `This figure is now ${now}, not ${was} — someone recorded meanwhile. Nothing was saved: refresh the page and type the total again.`;
/** A refusal thrown under the order's lock is the person's own sentence, not a fault to log. */
const refusal = (e: unknown, what: string): RecordResult => ({ ok: false, error: e instanceof ChainRefused ? e.message : userMessage(e, what) });


/** An LV order's panels are recorded on the LV worklists, never through a transformer write. */
const panelOrderRefusal = (mo: string) => `${mo} is an LV panel order — panels are recorded on the LV worklists.`;

/** Record output against a plan order line (MO × item) from the execution sheet.
 *  Creates a dated HandoverEntry — the analytics log stays the single source of truth. */
export async function recordOutput(formData: FormData): Promise<RecordResult> {
  try {
    const dateStr = String(formData.get("date") ?? "");
    let dept = String(formData.get("dept") ?? "");
    let bom = String(formData.get("bom") ?? "").trim();
    const mo = String(formData.get("mo") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    const qty = Number(formData.get("qty"));
    const planNo = Number(formData.get("planNo"));
    // the machine it was finished on, when the record came off a machine card
    const rawMachine = String(formData.get("machineId") ?? "").trim();
    const machineId = rawMachine && Number.isInteger(Number(rawMachine)) ? Number(rawMachine) : null;

    if (!parseISODate(dateStr)) return { ok: false, error: "Invalid date." };
    // An LV panel off a machine card: the fabrication bay's punches punch it,
    // so a panel recorded under "Cut" is punching; the other bays keep their
    // names. The row's own key records it — a panel's the LV stage's, never
    // the transformer bay's whose machine it ran on.
    const lvPanel = isLvItem(item); // a panel, a whole meter box or one of its parts
    if (lvPanel) dept = lvStageAt(dept) ?? dept;
    // the press is punching's second step, on the parts that take it — named
    // outright (the assistant's dated rows), never by a card: a bay is a stage
    const press = lvPanel && dept === LV_PRESS;
    if (press && !isPressItem(item)) return { ok: false, error: pressRefusalOn(mo || bom, item) };
    if (lvPanel ? !press && !(LV_STAGES as readonly string[]).includes(dept) : !isDept(dept)) return { ok: false, error: "Invalid department." };
    const guard = await requirePerm(ledgerPermKey(dept, item));
    if (guard.error) return { ok: false, error: guard.error };
    if (!bom) return { ok: false, error: "Missing BOM." };
    if (!lvPanel && !isItem(item)) return { ok: false, error: "Invalid component." };
    if (!lvPanel) {
      const stageRule = stageItemError(dept, item);
      if (stageRule) return { ok: false, error: stageRule };
    }
    if (lvPanel && !mo) return { ok: false, error: "A panel is recorded on its MO." };
    // every piece goes on the MO it was made for: a row with no MO counts on
    // no order
    if (!mo) return { ok: false, error: "Pick the order (MO) — every piece is recorded on the MO it was made for." };
    if (lvPanel && !Number.isInteger(qty)) return { ok: false, error: "Panels are recorded by the piece — enter a whole number." };
    if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: "Enter a quantity greater than zero." };
    if (!Number.isInteger(planNo) || planNo < 0) return { ok: false, error: "Invalid plan number." };

    // lines come from real orders, never free text. The master registry (monthly
    // plan) is the source of truth; weekly schedule/plan lines and prior log
    // entries (setup balances) are accepted as fallbacks.
    const order = await prisma.masterOrder.findFirst({ where: { mo }, select: { bom: true, line: true, holdAt: true } });
    // on hold: nothing is recorded on it until the planner releases it
    if (order && isOnHold(order)) return { ok: false, error: holdRefusal(mo) };
    // a panel is the LV order's and is filed under ITS plan's BOM; a
    // transformer component never goes on a panel order
    if (order?.line === "LV" && !lvPanel) return { ok: false, error: panelOrderRefusal(mo) };
    if (lvPanel) {
      if (!order || order.line !== "LV") return { ok: false, error: `${mo} is not an LV panel order.` };
      bom = order.bom;
    } else {
      const line =
        order ??
        (await prisma.planSchedule.findFirst({ where: { bom, mo, item } })) ??
        (await prisma.planOrder.findFirst({ where: { bom, mo, item } })) ??
        (await prisma.handoverEntry.findFirst({ where: { bom, mo } }));
      if (!line) return { ok: false, error: "This MO is not in the orders registry or any plan." };
    }

    // physical chain guard: painted ≤ shot blasted ≤ welded ≤ cut ≤ order qty
    const chainError = await checkOutputChain({ dept, bom, mo, item, qty });
    if (chainError) return { ok: false, error: chainError };

    // Fabrication is no longer held to the old nesting sheet: the material
    // a cut took is entered on the order's 🧱 (lib/server/moMaterial.ts)

    // a transformer MO filled ahead of its turn in the BOM is asked about first
    const fill = !lvPanel ? await fillOrderCheck(formData, bom, mo, item, dept) : { note: null };
    if ("refuse" in fill) return fill.refuse;

    // the day and shift the pieces count on: a record made this morning for
    // today is still the night shift's of the working day before
    // (lib/domain/recordingSlot.ts); a day or a shift said outright stands
    const { date, shift } = await getDatedSlot(dateStr, String(formData.get("shift") ?? ""));

    // queue recordings land in the global bucket (plan 0) — make sure it
    // exists; any other plan has to be one that was imported
    if (planNo === 0) {
      await prisma.plan.upsert({ where: { planNo: 0 }, create: { planNo: 0, startDate: date }, update: {} });
    } else if (!(await prisma.plan.findUnique({ where: { planNo }, select: { planNo: true } }))) {
      return { ok: false, error: `Plan ${planNo} does not exist — refresh the page.` };
    }

    const made = await prisma.$transaction(async (tx) => {
      // the record waits on its order's lock and is judged again under it —
      // a tracker or another card may be recording on the same MO this very moment
      await recheckChainLocked(tx, { dept, bom, mo, item, qty });
      const ledger = await tx.handoverEntry.create({
        data: { date, shift, dept, bom, mo, item, qty, planNo, source: "worklist", machineId, note: fill.note, createdBy: guard.user?.name ?? null },
      });
      // a painting record is a closing — it gets its row on the Close-out log
      await mirrorLedgerToCloseoutLog(tx, ledger, guard.user?.name ?? null);
      return { ledgerId: ledger.id };
    });
    for (const p of RECORD_PATHS) revalidatePath(p);
    await emitEvent({ type: "output.recorded", subject: mo || bom, summary: outputSentence({ qty, item, on: mo || bom, stage: dept }), data: { dept, mo, bom, item, qty } });
    return { ok: true, ledgerId: made.ledgerId };
  } catch (e) {
    return refusal(e, "save the output");
  }
}

/** One MO's typed total: the user types the NEW cumulative total for one
 *  MO × item at one stage — the Fab cell on the Plan Tracker, or the line of
 *  a later department (Weld / SHB / Paint) on its Floor page — behind the
 *  department's own key — the DIFFERENCE is recorded as a daily-log entry
 *  dated today, on this MO. A HIGHER total logs the work; a LOWER total is a
 *  correction — a negative row, or on a closing (Painting, the core's Shot
 *  Blast) the order's own rows lowered so its Close-out row follows. Either way the
 *  physical chain (painted ≤ shot blasted ≤ welded ≤ cut ≤ order qty,
 *  delivered ≤ finished) is re-checked as a whole. */
export async function recordTrackerTotal(formData: FormData): Promise<RecordResult> {
  try {
    const dept = String(formData.get("dept") ?? "");
    const bom = String(formData.get("bom") ?? "").trim();
    const mo = String(formData.get("mo") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    const newTotal = Number(formData.get("total"));

    if (!isDept(dept) && dept !== DELIVERED_STAGE) return { ok: false, error: "Invalid department." };
    const guard = await requirePerm(trackerPermKey(dept));
    if (guard.error) return { ok: false, error: guard.error };
    // the tracker's cells take the Fab column only: the departments after it
    // record on their Floor page, on what the one before handed over
    const onFloor = typedOnFloor(formData);
    if (isFloorRecordDept(dept) && !onFloor) return { ok: false, error: floorOnlyRefusal(dept) };
    if (!bom || !mo) return { ok: false, error: "Missing MO / BOM." };
    if (!isItem(item)) return { ok: false, error: "Invalid component." };
    const stageRule = stageItemError(dept, item);
    if (stageRule) return { ok: false, error: stageRule };
    if (!Number.isInteger(newTotal) || newTotal < 0) return { ok: false, error: "Enter a whole number ≥ 0." };

    const [agg, order] = await Promise.all([
      prisma.handoverEntry.aggregate({ where: { mo, item, dept }, _sum: { qty: true } }),
      prisma.masterOrder.findUnique({ where: { mo }, select: { planQty: true, line: true, holdAt: true } }),
    ]);
    if (order?.line === "LV") return { ok: false, error: panelOrderRefusal(mo) };
    // on hold: its cells take no total, up or down, until it is released
    if (order && isOnHold(order)) return { ok: false, error: holdRefusal(mo) };
    const current = agg._sum.qty ?? 0;
    // the total was typed from the figure on the page; if the ledger moved
    // since, the difference below would be counted from the wrong figure
    const shown = shownStageTotal(current, order?.planQty ?? 0);
    const stale = staleTotalError(readBase(formData.get("base")), shown);
    if (stale) return { ok: false, error: stale };
    const delta = newTotal - current;
    if (delta === 0) return { ok: false, error: "Nothing changed — the total is already " + current + "." };
    // the cell shows the ledger capped at the order quantity; when the ledger
    // already stands above it, only a correction downwards can be typed —
    // adding to a figure the page does not show would record from the wrong base
    if (current > shown && newTotal > shown) {
      return { ok: false, error: `${mo} has ${current} recorded at ${deptLabel(dept)} but the order is for ${order?.planQty} — lower the total or correct the order quantity first.` };
    }

    // physical chain guard, checked AFTER the proposed change in BOTH
    // directions: an increase can't out-run upstream/order qty, and a
    // decrease can't leave downstream output hanging (e.g. cut below welded)
    const chainError = await checkOutputChain({ dept, bom, mo, item, qty: delta });
    if (chainError) return { ok: false, error: chainError };
    // more on this MO ahead of its turn in the BOM is asked about first
    const fill = delta > 0 ? await fillOrderCheck(formData, bom, mo, item, dept) : { note: null };
    if ("refuse" in fill) return fill.refuse;

    // the day and shift the record counts on (the night shift's is typed the
    // next morning — lib/domain/recordingSlot.ts); plan = whichever plan
    // covers that day (ahead-of-plan work falls back to the newest plan, then
    // the setup bucket 0)
    const { date: today, shift } = await getStageSlot(dept);
    const [windows, settings] = await Promise.all([getPlanWindows(), getSettings()]);
    const planNo =
      findPlanForDate(windows, today, settings.leadCut) ??
      (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
    await prisma.plan.upsert({
      where: { planNo },
      create: { planNo, startDate: today },
      update: {},
    });

    const by = guard.user?.name ?? null;
    await prisma.$transaction(async (tx) => {
      // under the order's lock: the difference is only right while the total
      // it was measured from still stands — a second person typing the same
      // total a moment later is told so instead of being counted on top
      await lockOrder(tx, mo);
      const now = (await tx.handoverEntry.aggregate({ where: { mo, item, dept }, _sum: { qty: true } }))._sum.qty ?? 0;
      if (!sameTotal(now, current)) throw new ChainRefused(movedMeanwhile(current, now));
      const chainNow = await checkOutputChain({ dept, bom, mo, item, qty: delta }, tx);
      if (chainNow) throw new ChainRefused(chainNow);
      // a closing taken back lowers the order's own rows, so its Close-out row follows
      if (delta < 0 && isClosingStage(dept, item)) {
        await takeBackRecorded(tx, { dept, mo, item, qty: -delta, by, ...(onFloor ? { on: "the Floor" } : {}) });
        return;
      }
      const ledger = await tx.handoverEntry.create({
        data: {
          date: today, shift, dept, bom, mo, item, qty: delta, planNo, source: onFloor ? "floor" : "tracker",
          // negative corrections say exactly what happened for the audit trail
          note: delta < 0 ? `${onFloor ? "floor" : "tracker"} correction: total ${current} → ${newTotal}` : fill.note,
          createdBy: by,
        },
      });
      // a Paint / SHB closing gets its row on the Close-out log, on this MO
      await mirrorLedgerToCloseoutLog(tx, ledger, by);
    });
    for (const p of RECORD_PATHS) revalidatePath(p);
    await emitEvent({ type: "output.recorded", subject: mo, summary: outputSentence({ qty: delta, item, on: mo, stage: dept, total: newTotal }), data: { dept, mo, bom, item, qty: delta } });
    return { ok: true };
  } catch (e) {
    return refusal(e, "save the total");
  }
}

/** Record output on a BOM group row and DISTRIBUTE it across the member MOs
 *  in the fill order: each MO absorbs up to its own chain headroom (upstream
 *  − done, and the order qty for Cut), the rest flows to the next MO.
 *  All-or-nothing: if the quantity doesn't fit the whole group, nothing is
 *  saved and the error says how much fits. `qty` = pieces to ADD (a minus
 *  takes back). The Plan Tracker's merged BOM row (`source` "tracker", the
 *  Fab column) and a Floor page's merged line (`source` "floor", the
 *  departments after it) send
 *  the NEW group `total` with the `base` it showed instead, and fill what the
 *  weekly plans still ask of each MO first — the oldest week first, in the
 *  fill order — before the rest fills them up to their room (spreadWeeksFirst). Less than before
 *  is a correction and comes off the MOs filled last, never below what the
 *  next stage already took — on a closing by lowering the order's own
 *  records, so its Close-out row follows. */
export async function recordGroupOutput(formData: FormData): Promise<RecordResult> {
  try {
    const dept = String(formData.get("dept") ?? "");
    const bom = String(formData.get("bom") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    const mos = [...new Set(String(formData.get("mos") ?? "").split(",").map((s) => s.trim()).filter(Boolean))];

    // the Plan Tracker's merged BOM row types a TOTAL for the whole group;
    // the floor's weekly cells do too, with their day — each behind the
    // department's own key (Delivered only on the tracker)
    // a typed TOTAL, from either screen — the tracker's Fab column ("tracker"),
    // a Floor page's line of a later department ("floor"); else pieces to add
    const source = String(formData.get("source") ?? "");
    const onFloor = source === "floor";
    const fromTracker = onFloor || source === "tracker";
    if (!isDept(dept) && !(fromTracker && dept === DELIVERED_STAGE)) return { ok: false, error: "Invalid department." };

    const guard = fromTracker ? await requirePerm(trackerPermKey(dept)) : await requireDeptEdit(dept);
    if (guard.error) return { ok: false, error: guard.error };
    const by = guard.user?.name ?? null;
    // the tracker's merged row takes the Fab column only (floorOnlyRefusal)
    if (source === "tracker" && isFloorRecordDept(dept)) return { ok: false, error: floorOnlyRefusal(dept) };
    if (!bom) return { ok: false, error: "Missing BOM." };
    if (!isItem(item)) return { ok: false, error: "Invalid component." };
    const stageRule = stageItemError(dept, item);
    if (stageRule) return { ok: false, error: stageRule };
    if (mos.length === 0) return { ok: false, error: "The group has no MOs to distribute over." };

    // the member orders + their per-dept ledger totals for this component,
    // per MO in the fill order (the order the tracker lists them)
    const list = await loadGroupMembers(bom, item, mos);
    if (!list) return { ok: false, error: `An MO in the group is not on ${bom}, or is in no plan or log — refresh the page.` };
    const panelOrder = list.find((m) => m.o?.line === "LV");
    if (panelOrder) return { ok: false, error: panelOrderRefusal(panelOrder.mo) };
    // the orders on hold take no part in the spread (memberRoom): nothing
    // lands on them and nothing comes off them until they are released
    const onHold = heldMembers(list);
    const allHeld = groupHoldRefusal(bom, mos, onHold);
    if (allHeld) return { ok: false, error: allHeld };
    // The Plan Tracker's merged row sends the TOTAL the group should read: 6
    // typed as 5 takes 1 back. The difference is measured here, against the
    // group as the tracker shows it now — never a figure a stale page shows.
    let delta: number;
    let newTotal: number | null = null;
    // what each weekly plan still asks of each MO — filled first, the oldest
    // week first and in the fill order, before any piece runs ahead of the plans
    let weekNeeds: Map<string, number>[] | undefined;
    if (fromTracker) {
      newTotal = Number(formData.get("total"));
      if (!Number.isInteger(newTotal) || newTotal < 0) return { ok: false, error: "Enter a whole number ≥ 0." };
      // the page shows each member capped at its order quantity; an order whose
      // ledger already stands above it cannot be typed over as a group — the
      // difference would be taken from a figure the page never showed
      const over = list.find((m) => m.o && m.o.planQty > 0 && memberAt(m, dept) > m.o.planQty);
      // its own cell is closed while it is on hold: the release comes first
      if (over) return { ok: false, error: `${over.mo} has ${memberAt(over, dept)} recorded at ${deptLabel(dept)} but the order is for ${over.o!.planQty} — ${onHold.includes(over.mo) ? "release its hold, then " : ""}correct that order's own cell or its quantity first.` };
      const stale = staleTotalError(readBase(formData.get("base")), groupShownTotal(list, dept));
      if (stale) return { ok: false, error: stale };
      const current = groupTotal(list, dept);
      delta = newTotal - current;
      if (delta === 0) return { ok: false, error: `Nothing changed — the group total is already ${current}.` };
      const stage = weeklyStageOfDept(dept, item);
      if (delta > 0 && list.length > 1 && stage) weekNeeds = (await getWeekPlansAsking(list.map((m) => m.mo))).map((days) => weeklyNeedByMo(days, item, stage));
    } else {
      delta = Number(formData.get("qty"));
      if (!Number.isInteger(delta) || delta === 0) return { ok: false, error: "Enter a whole number of pieces — a minus takes back pieces recorded by mistake." };
    }
    // a closing has its row on the Close-out log: taking it back lowers the
    // order's own records, so the Close-out row follows (lib/server/takeBack.ts)
    const takesBackRows = delta < 0 && isClosingStage(dept, item);

    // Per-MO headroom and the fill order are ONE rule, shared with the
    // worklists' own preview — see lib/server/groupRecord and
    // lib/domain/groupSpread.
    const spread = spreadGroupChange(list, dept, item, delta, undefined, weekNeeds);
    if (spread.left > 0) {
      return {
        ok: false,
        error: (delta > 0
          ? `Only ${spread.fits} pcs fit across this group (chain limits: upstream done / order quantities) — nothing was saved.`
          : `Only ${spread.fits} pcs can be taken back — the rest already moved on to the next stage. Nothing was saved.`) + heldNote(onHold),
      };
    }
    // the day and shift the record counts on; plan = whichever plan covers that day (same as tracker cells)
    const { date: today, shift } = await getStageSlot(dept);
    const [windows, settings] = await Promise.all([getPlanWindows(), getSettings()]);
    const planNo =
      findPlanForDate(windows, today, settings.leadCut) ??
      (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
    await prisma.plan.upsert({ where: { planNo }, create: { planNo, startDate: today }, update: {} });

    await prisma.$transaction(async (tx) => {
      // every member's lock, always in the same order, then the members read
      // again through the transaction and the change spread over what they
      // hold NOW: had one of them moved, the pieces would land on room that is
      // no longer there
      await lockOrders(tx, list.map((m) => m.mo));
      const held = await loadGroupMembers(bom, item, mos, tx);
      if (!held) throw new ChainRefused(`An MO in the group is not on ${bom} any more — refresh the page.`);
      // a typed total is a difference from the group's total: it only stands while that total does
      if (fromTracker && !sameTotal(groupTotal(held, dept), groupTotal(list, dept))) throw new ChainRefused(movedMeanwhile(groupTotal(list, dept), groupTotal(held, dept)));
      const spreadNow = spreadGroupChange(held, dept, item, delta, undefined, weekNeeds);
      if (spreadNow.left > 0) throw new ChainRefused(`Someone recorded on these orders meanwhile: only ${spreadNow.fits} pcs ${delta > 0 ? "fit across this group" : "can be taken back"} now — nothing was saved. Refresh the page.${heldNote(heldMembers(held))}`);
      const alloc = new Map(spreadNow.alloc.map((x) => [x.mo, x.qty]));
      for (const [mo, q] of alloc) {
        if (takesBackRows) {
          await takeBackRecorded(tx, { dept, mo, item, qty: -q, by, ...(onFloor ? { on: "the Floor" } : {}) });
          continue;
        }
        const ledger = await tx.handoverEntry.create({
          data: {
            date: today, shift, dept, bom, mo, item, qty: q, planNo,
            source: fromTracker ? source : "worklist",
            note: [
              delta < 0 ? (newTotal !== null ? `group correction: ${bom} ${item} total → ${newTotal}` : "correction") : "",
              alloc.size > 1 ? `group record on ${bom}${weekNeeds?.length ? " · the weekly plans' MOs first, oldest week first" : ""}` : "",
            ].filter(Boolean).join(" · ") || null,
            createdBy: by,
          },
        });
        await mirrorLedgerToCloseoutLog(tx, ledger, by);
      }
    // a wide group holds every member and writes on each: room to finish
    }, { timeout: 30_000 });
    for (const p of RECORD_PATHS) revalidatePath(p);
    const on = mos.length === 1 ? mos[0] : `${bom} (${mos.length} orders)`;
    await emitEvent({ type: "output.recorded", subject: on, summary: outputSentence({ qty: delta, item, on, stage: dept, total: newTotal }), data: { dept, bom, mos, item, qty: delta } });
    return { ok: true };
  } catch (e) {
    return refusal(e, "save the output");
  }
}

/** ADMIN ONLY — re-date a fabrication-worklist line, or schedule a PART of a
 *  date-less one (origISO ""): pick the date AND a quantity from the open
 *  pool; several parts on different dates are fine — the rest stays in the
 *  pool. Stored as overrides on top of the plan; the plan itself is never
 *  touched, so reverting always restores the original state.
 *  `fromISO` moves an already-scheduled part to another date (same qty). */
export async function setWorklistDate(formData: FormData): Promise<RecordResult> {
  try {
    const guard = await requireAdmin();
    if (guard.error) return { ok: false, error: guard.error };
    const bom = String(formData.get("bom") ?? "").trim();
    const mo = String(formData.get("mo") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    const origISO = String(formData.get("origISO") ?? "").trim(); // "" = the line had no date
    const newDate = parseISODate(String(formData.get("date") ?? ""));
    if (!bom || !mo) return { ok: false, error: "Missing MO / BOM." };
    if (!isItem(item)) return { ok: false, error: "Invalid component." };
    if (origISO && !parseISODate(origISO)) return { ok: false, error: "Invalid original date." };
    if (!newDate) return { ok: false, error: "Pick the new date." };
    const by = guard.user?.name ?? null;

    // a real plan tranche moves WHOLESALE — one override per original date
    if (origISO !== "") {
      await prisma.$transaction(async (tx) => {
        await tx.worklistDateOverride.deleteMany({ where: { bom, mo, item, origISO } });
        await tx.worklistDateOverride.create({ data: { bom, mo, item, origISO, newDate, createdBy: by } });
      });
      revalidatePath("/worklist/cut");
      return { ok: true };
    }

    // date-less line: schedule a PART (qty) of the pool on the chosen date,
    // or move an existing part (fromISO) keeping its quantity
    const fromISO = String(formData.get("fromISO") ?? "").trim();
    const parts = await prisma.worklistDateOverride.findMany({ where: { bom, mo, item, origISO: "" } });

    if (fromISO) {
      const src = parts.find((p) => toISODate(p.newDate) === fromISO);
      if (!src) return { ok: false, error: "That scheduled part no longer exists — refresh the page." };
      await prisma.$transaction(async (tx) => {
        await tx.worklistDateOverride.deleteMany({ where: { id: src.id } });
        await tx.worklistDateOverride.upsert({
          where: { bom_mo_item_origISO_newDate: { bom, mo, item, origISO: "", newDate } },
          // moving onto a date that already has a part merges the quantities
          create: { bom, mo, item, origISO: "", newDate, qty: src.qty, baseDone: src.baseDone, createdBy: by },
          update: { qty: { increment: src.qty ?? 0 }, createdBy: by },
        });
      });
      revalidatePath("/worklist/cut");
      return { ok: true };
    }

    const qty = Number(formData.get("qty"));
    if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: "Enter the quantity to schedule (> 0)." };

    // the pool = what the order still needs minus what other parts already
    // claimed — mirrors exactly what the worklist shows as available
    const [order, agg] = await Promise.all([
      prisma.masterOrder.findUnique({ where: { mo } }),
      prisma.handoverEntry.aggregate({ where: { mo, item, dept: "Cut" }, _sum: { qty: true } }),
    ]);
    const done = agg._sum.qty ?? 0;
    if (order) {
      const osp = { CF: order.ospCF, TC: order.ospTC, TN: order.ospTN, CB: order.ospCB } as const;
      const open = Math.max(0, order.planQty - (osp[item as keyof typeof osp] ?? 0) - done);
      // other parts' still-open share (same FIFO math the worklist displays);
      // the part already on the chosen date is REPLACED below, so its old
      // quantity neither claims nor consumes
      const others = parts
        .filter((p) => p.qty != null && toISODate(p.newDate) !== toISODate(newDate))
        .sort((a, b) => (a.newDate < b.newDate ? -1 : 1));
      const base = others.length > 0 ? Math.min(...others.map((p) => p.baseDone)) : done;
      let consumed = Math.max(0, done - base);
      let claimed = 0;
      for (const p of others) {
        const used = Math.min(consumed, p.qty!);
        consumed -= used;
        claimed += Math.max(0, p.qty! - used);
      }
      const free = Math.max(0, open - claimed);
      if (qty > free) {
        return { ok: false, error: `Only ${free} pcs are still unscheduled on this line (${open} open − ${claimed} already scheduled).` };
      }
    }

    await prisma.worklistDateOverride.upsert({
      where: { bom_mo_item_origISO_newDate: { bom, mo, item, origISO: "", newDate } },
      create: { bom, mo, item, origISO: "", newDate, qty, baseDone: done, createdBy: by },
      // scheduling the same date again REPLACES that day's quantity
      update: { qty, createdBy: by },
    });
    revalidatePath("/worklist/cut");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the date") };
  }
}

/** ADMIN ONLY — revert a re-dated line: back to its original plan date, or
 *  back into the date-less pool for an admin-scheduled part (origISO "" —
 *  `date` picks WHICH part when the line was scheduled in several parts). */
export async function clearWorklistDate(formData: FormData): Promise<RecordResult> {
  try {
    const guard = await requireAdmin();
    if (guard.error) return { ok: false, error: guard.error };
    const bom = String(formData.get("bom") ?? "").trim();
    const mo = String(formData.get("mo") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    const origISO = String(formData.get("origISO") ?? "").trim();
    const dateISO = String(formData.get("date") ?? "").trim(); // the part's current date ("" = all)
    if (!bom || !mo || !isItem(item)) return { ok: false, error: "Invalid line." };
    const date = dateISO ? parseISODate(dateISO) : null;
    await prisma.worklistDateOverride.deleteMany({
      where: { bom, mo, item, origISO, ...(origISO === "" && date ? { newDate: date } : {}) },
    });
    revalidatePath("/worklist/cut");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e, "clear the date") };
  }
}

const ALL_WORKLIST_PATHS = ["/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/tracker", "/"];

/** ADMIN ONLY — remove a line from a dept's worklist view. Plans, logs and the
 *  registry are untouched; the hidden line can be restored from the same page. */
export async function hideWorklistLine(formData: FormData): Promise<RecordResult> {
  try {
    const guard = await requireAdmin();
    if (guard.error) return { ok: false, error: guard.error };
    const dept = String(formData.get("dept") ?? "");
    const bom = String(formData.get("bom") ?? "").trim();
    const mo = String(formData.get("mo") ?? "").trim(); // "" for BOM-level queue lines
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    if (!isDept(dept)) return { ok: false, error: "Invalid department." };
    if (!bom || !isItem(item)) return { ok: false, error: "Invalid line." };
    await prisma.worklistLineHide.upsert({
      where: { dept_bom_mo_item: { dept, bom, mo, item } },
      create: { dept, bom, mo, item, createdBy: guard.user?.name ?? null },
      update: {},
    });
    for (const p of ALL_WORKLIST_PATHS) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e, "hide the line") };
  }
}

/** ADMIN ONLY — bring a hidden line back to the dept's worklist. */
export async function unhideWorklistLine(formData: FormData): Promise<RecordResult> {
  try {
    const guard = await requireAdmin();
    if (guard.error) return { ok: false, error: guard.error };
    const dept = String(formData.get("dept") ?? "");
    const bom = String(formData.get("bom") ?? "").trim();
    const mo = String(formData.get("mo") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    if (!isDept(dept) || !bom || !isItem(item)) return { ok: false, error: "Invalid line." };
    await prisma.worklistLineHide.deleteMany({ where: { dept, bom, mo, item } });
    for (const p of ALL_WORKLIST_PATHS) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e, "show the line again") };
  }
}

/** Fabrication's own "Outside the weekly plan" list: the supervisor puts an
 *  order's part on it from the worklist — what he will cut that this week's
 *  plan does not ask for — without a trip to the Plan Tracker. It is the
 *  same line a Plan Tracker push makes (the Cut key instead of tracker.push),
 *  so it is recorded on its row like one. Only a real, open transformer order
 *  the plan tracker carries, a component it needs, and no more than it still
 *  owes Fabrication; a line already on this week's plan is recorded there.
 *  Adding to a line already on the list adds to what it still has open. */
export async function addOutsidePlanWork(formData: FormData): Promise<RecordResult> {
  try {
    const guard = await requireDeptEdit("Cut");
    if (guard.error) return { ok: false, error: guard.error };
    const mo = String(formData.get("mo") ?? "").trim().toUpperCase();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    const qty = Number(formData.get("qty"));
    if (!mo) return { ok: false, error: "Pick the order (MO)." };
    if (!isItem(item)) return { ok: false, error: "Pick the component." };
    if (!Number.isInteger(qty) || qty <= 0) return { ok: false, error: "Enter a whole number of pieces greater than zero." };

    const order = await prisma.masterOrder.findUnique({ where: { mo } });
    if (!order) return { ok: false, error: `${mo} is not on the Plan Tracker.` };
    if (order.line === "LV") return { ok: false, error: panelOrderRefusal(mo) };
    if (order.status !== "open") return { ok: false, error: `${mo} is closed.` };
    if (isOnHold(order)) return { ok: false, error: holdRefusal(mo) };
    if (!applicableItems(order).includes(item as Item)) return { ok: false, error: `${mo} does not need ${item}.` };

    const newest = await prisma.plan.findFirst({ where: { planNo: { gt: 0 } }, orderBy: { planNo: "desc" }, select: { planNo: true } });
    const [cut, onTheWeek] = await Promise.all([
      prisma.handoverEntry.aggregate({ where: { mo, item, dept: "Cut" }, _sum: { qty: true } }),
      newest ? prisma.planSchedule.findFirst({ where: { planNo: newest.planNo, mo, item, qty: { gt: 0 } }, select: { id: true } }) : null,
    ]);
    if (onTheWeek) return { ok: false, error: `${item} of ${mo} is on this week's plan (plan ${newest!.planNo}) — record it on the weekly plan above.` };
    const done = cut._sum.qty ?? 0;
    const remaining = Math.max(0, order.planQty - ospOf(order, item as Item) - done);
    // a line already on the list (the Plan Tracker's push, or an earlier add)
    // keeps what it still has open — the new pieces come on top of it
    const existing = await prisma.worklistPush.findUnique({ where: { dept_mo_item: { dept: "Cut", mo, item } } });
    const open = existing ? Math.max(0, existing.qty - Math.max(0, done - existing.baseDone)) : 0;
    if (open + qty > remaining) {
      return { ok: false, error: open > 0 ? `Only ${remaining} ${item} of ${mo} are still to cut, and ${open} are already on the list.` : `Only ${remaining} ${item} of ${mo} are still to cut.` };
    }

    await prisma.worklistPush.upsert({
      where: { dept_mo_item: { dept: "Cut", mo, item } },
      // baseDone = what is cut NOW: only what is recorded after it counts against the line
      create: { dept: "Cut", bom: order.bom, mo, item, qty, baseDone: done, createdBy: guard.user?.name ?? null },
      update: { qty: open + qty, baseDone: done, createdBy: guard.user?.name ?? null },
    });
    for (const p of ["/worklist/cut", "/tracker"]) revalidatePath(p);
    await emitEvent({ type: "order.pushed", subject: mo, summary: `Put ${qty} × ${item} of ${mo} on Fabrication's work outside the weekly plan`, data: { mo, dept: "Cut", lines: [`${qty} × ${item}`] } });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e, "add the work") };
  }
}

/** ADMIN ONLY — take a tracker-pushed line off a dept's worklist. */
export async function removeWorklistPush(formData: FormData): Promise<RecordResult> {
  try {
    const guard = await requireAdmin();
    if (guard.error) return { ok: false, error: guard.error };
    const dept = String(formData.get("dept") ?? "");
    const mo = String(formData.get("mo") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    if (!isDept(dept) || !mo || !isItem(item)) return { ok: false, error: "Invalid line." };
    await prisma.worklistPush.deleteMany({ where: { dept, mo, item } });
    for (const p of ALL_WORKLIST_PATHS) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: userMessage(e, "remove the line") };
  }
}

/** Send a piece BACK upstream: a "finished" piece turned out incomplete.
 *  Deducts the qty from the upstream ledger (negative entry, source "return")
 *  and opens a row in the upstream dept's Returns table until re-delivered. */
export async function returnToUpstream(formData: FormData): Promise<RecordResult> {
  try {
    const fromDept = String(formData.get("fromDept") ?? "");
    const bom = String(formData.get("bom") ?? "").trim();
    const mo = String(formData.get("mo") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    const qty = Number(formData.get("qty"));
    const reason = String(formData.get("reason") ?? "").trim();

    const toDept = isDept(fromDept) ? UPSTREAM_OF[fromDept] : undefined;
    if (!toDept) return { ok: false, error: "Invalid department." };
    const guard = await requireDeptEdit(fromDept);
    if (guard.error) return { ok: false, error: guard.error };
    if (!bom || !isItem(item)) return { ok: false, error: "Invalid line." };
    if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: "Enter a quantity greater than zero." };
    if (!reason) return { ok: false, error: "Write the reason — the upstream dept needs to know what to fix." };
    const lineError = await orderLineError(bom, mo || null);
    if (lineError) return { ok: false, error: lineError };
    // on hold: its pieces stay where they are until it is released
    const holdError = await orderHoldError(mo);
    if (holdError) return { ok: false, error: holdError };

    // can only return what is actually WAITING in this queue (upstream − consumed)
    const scope = mo ? { mo, item } : { bom, item };
    const waiting = async (db: Prisma.TransactionClient | typeof prisma) => {
      const sums = await db.handoverEntry.groupBy({ by: ["dept"], where: scope, _sum: { qty: true } });
      const tot = (d: string) => sums.find((x) => x.dept === d)?._sum.qty ?? 0;
      return tot(toDept) - tot(fromDept);
    };
    const tooMany = (available: number) => `Only ${Math.max(0, available)} pcs are waiting in this queue — cannot return ${qty}.`;
    const available = await waiting(prisma);
    if (qty > available) return { ok: false, error: tooMany(available) };

    // the deduction lands where a record made this minute would
    const { date, shift } = await getRecordingSlot();
    await prisma.plan.upsert({ where: { planNo: 0 }, create: { planNo: 0, startDate: date }, update: {} });
    const made = await prisma.$transaction(async (tx) => {
      // under the order's lock, on what waits NOW: a record that took these
      // pieces on meanwhile must not be left with more done than it was given
      await lockOrder(tx, orderLockKey({ mo, bom }));
      const now = await waiting(tx);
      if (qty > now) throw new ChainRefused(tooMany(now));
      const ledger = await tx.handoverEntry.create({
        data: { date, shift, dept: toDept, bom, mo: mo || null, item, qty: -qty, planNo: 0, source: "return", note: reason, createdBy: guard.user?.name ?? null },
      });
      const ret = await tx.returnEntry.create({
        data: { date, fromDept, toDept, bom, mo: mo || null, item, qty, reason, handoverId: ledger.id },
      });
      return { id: ret.id, ledgerId: ledger.id };
    });
    for (const p of ["/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/handover", "/", "/tracker", "/trace"]) {
      revalidatePath(p);
    }
    await emitEvent({
      type: "work.returned",
      subject: mo || bom,
      summary: `Returned ${qty} × ${item} on ${mo || bom} from ${deptLabel(fromDept)} to ${deptLabel(toDept)} — ${reason}`,
      data: { fromDept, toDept, mo, bom, item, qty, reason },
    });
    return { ok: true, ...made };
  } catch (e) {
    return refusal(e, "return it");
  }
}

/** The return was fixed: put the qty BACK on this dept's ledger (positive
 *  entry) so it reappears downstream immediately, and close the return. */
export async function redeliverReturn(formData: FormData): Promise<RecordResult> {
  try {
    const id = Number(formData.get("id"));
    if (!Number.isInteger(id)) return { ok: false, error: "Invalid id." };
    const ret = await prisma.returnEntry.findUnique({ where: { id } });
    if (!ret) return { ok: false, error: "Return not found." };
    if (ret.status !== "open") return { ok: false, error: "Already re-delivered." };
    // re-delivering writes to the UPSTREAM dept's ledger — that dept's permission
    const guard = await requireDeptEdit(ret.toDept);
    if (guard.error) return { ok: false, error: guard.error };
    // on hold: the pieces go back on its ledger once it is released
    const holdError = await orderHoldError(ret.mo);
    if (holdError) return { ok: false, error: holdError };

    const { date, shift } = await getRecordingSlot();
    const ledgerId = await prisma.$transaction(async (tx) => {
      // closed first, and only while still open: a second tap (or a second
      // screen) re-delivering the same return credits the department once
      const closed = await tx.returnEntry.updateMany({ where: { id, status: "open" }, data: { status: "resolved" } });
      if (closed.count === 0) return null;
      // the pieces go back on the order's ledger in its turn, like any record on it
      await lockOrder(tx, orderLockKey(ret));
      const ledger = await tx.handoverEntry.create({
        data: {
          date, shift, dept: ret.toDept, bom: ret.bom, mo: ret.mo, item: ret.item,
          qty: ret.qty, planNo: 0, source: "return", note: `re-delivered (was: ${ret.reason})`,
          createdBy: guard.user?.name ?? null,
        },
      });
      return ledger.id;
    });
    if (ledgerId === null) return { ok: false, error: "Already re-delivered." };
    for (const p of ["/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/handover", "/", "/tracker", "/trace"]) {
      revalidatePath(p);
    }
    await emitEvent({
      type: "work.redelivered",
      subject: ret.mo || ret.bom,
      summary: `Delivered ${ret.qty} × ${ret.item} on ${ret.mo || ret.bom} again from ${deptLabel(ret.toDept)}, fixed (was: ${ret.reason})`,
      data: { dept: ret.toDept, fromDept: ret.fromDept, mo: ret.mo, bom: ret.bom, item: ret.item, qty: ret.qty },
    });
    return { ok: true, ledgerId };
  } catch (e) {
    return { ok: false, error: userMessage(e, "deliver it again") };
  }
}

const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MB per photo
const MAX_PHOTOS = 6;
// extensions the /uploads/notes route can serve with a real image MIME —
// anything else is stored as .jpg so no foreign extension ever hits disk
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);

/** Attach a note (text + optional photos) to a queue line — documents the real
 *  state of an order: missing parts, defects, disputed "done" claims. */
export async function addQueueNote(formData: FormData): Promise<RecordResult> {
  try {
    const bom = String(formData.get("bom") ?? "").trim();
    const mo = String(formData.get("mo") ?? "").trim();
    const item = String(formData.get("item") ?? "").trim().toUpperCase();
    const dept = String(formData.get("dept") ?? "");
    const text = String(formData.get("text") ?? "").trim();

    if (!bom) return { ok: false, error: "Missing BOM." };
    if (!isItem(item)) return { ok: false, error: "Invalid component." };
    if (!isDept(dept)) return { ok: false, error: "Invalid department." };
    const guard = await requireDeptEdit(dept);
    if (guard.error) return { ok: false, error: guard.error };

    const files = formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
    if (!text && files.length === 0) return { ok: false, error: "Write a note or attach a photo." };
    if (files.length > MAX_PHOTOS) return { ok: false, error: `Max ${MAX_PHOTOS} photos per note.` };

    const urls: string[] = [];
    const useBlob = !!process.env.BLOB_READ_WRITE_TOKEN; // Vercel Blob (cloud + any machine with the token)
    if (files.length > 0 && !useBlob && process.env.VERCEL) {
      // ephemeral filesystem and no blob token — refuse clearly instead of losing files
      return { ok: false, error: "Photo storage is not configured — ask the admin." };
    }
    if (files.length > 0) {
      const dir = path.join(process.cwd(), "uploads", "notes");
      if (!useBlob) await mkdir(dir, { recursive: true });
      for (const f of files) {
        if (!f.type.startsWith("image/")) return { ok: false, error: `"${f.name}" is not an image.` };
        if (f.size > MAX_PHOTO_BYTES) return { ok: false, error: `"${f.name}" is larger than 10 MB.` };
        const rawExt = path.extname(f.name).toLowerCase();
        const ext = IMAGE_EXTENSIONS.has(rawExt) ? rawExt : ".jpg";
        const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
        if (useBlob) {
          const blob = await put(`notes/${name}`, Buffer.from(await f.arrayBuffer()), {
            access: "public",
            contentType: f.type,
            addRandomSuffix: true, // unguessable URL — the app itself stays behind login
          });
          urls.push(blob.url);
        } else {
          // local fallback: outside public/ — production only serves public assets
          // snapshotted at build time, so these go through the /uploads/notes route
          await writeFile(path.join(dir, name), Buffer.from(await f.arrayBuffer()));
          urls.push(`/uploads/notes/${name}`);
        }
      }
    }

    const note = await prisma.queueNote.create({
      data: { bom, mo: mo || null, item, dept, text, photos: urls.length > 0 ? JSON.stringify(urls) : null },
    });
    revalidatePath("/worklist/cut");
    revalidatePath("/worklist/welding");
    revalidatePath("/worklist/shotblast");
    revalidatePath("/worklist/painting");
    const quoted = text ? `: “${text.replace(/\s+/g, " ")}”` : "";
    const pics = urls.length > 0 ? ` (${urls.length} photo${urls.length === 1 ? "" : "s"})` : "";
    await emitEvent({
      type: "worklist.noted",
      subject: mo || bom,
      summary: `Noted on ${item} of ${mo || bom} — ${deptLabel(dept)}${pics}${quoted}`,
      data: { dept, bom, mo: mo || null, item, noteId: note.id },
    });
    return { ok: true, id: note.id };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the note") };
  }
}

/** Edit a note's text (photos stay as they are). */
export async function updateQueueNote(formData: FormData): Promise<RecordResult> {
  const id = Number(formData.get("id"));
  const text = String(formData.get("text") ?? "").trim();
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid id." };
  const note = await prisma.queueNote.findUnique({ where: { id } });
  if (!note) return { ok: false, error: "Note not found." };
  const guard = await requireDeptEdit(note.dept);
  if (guard.error) return { ok: false, error: guard.error };
  const photos: string[] = note.photos ? JSON.parse(note.photos) : [];
  if (!text && photos.length === 0) return { ok: false, error: "A note needs text or a photo." };
  await prisma.queueNote.update({ where: { id }, data: { text } });
  revalidatePath("/worklist/cut");
  revalidatePath("/worklist/welding");
  revalidatePath("/worklist/shotblast");
  revalidatePath("/worklist/painting");
  return { ok: true };
}

/** Delete a note permanently, including its photo files. */
export async function deleteQueueNote(formData: FormData): Promise<RecordResult> {
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid id." };
  const note = await prisma.queueNote.findUnique({ where: { id } });
  if (!note) return { ok: false, error: "Note not found." };
  const guard = await requireDeptEdit(note.dept);
  if (guard.error) return { ok: false, error: guard.error };
  for (const p of note.photos ? (JSON.parse(note.photos) as string[]) : []) {
    try {
      if (p.startsWith("http")) {
        await del(p); // Vercel Blob photo
      } else {
        // legacy local-disk photo; the hint keeps the bundler from tracing the
        // whole project into every function that imports these actions
        await rm(path.join(/*turbopackIgnore: true*/ process.cwd(), p));
      }
    } catch {
      /* photo file already gone — fine */
    }
  }
  await prisma.queueNote.delete({ where: { id } });
  revalidatePath("/worklist/cut");
  revalidatePath("/worklist/welding");
  revalidatePath("/worklist/shotblast");
  revalidatePath("/worklist/painting");
  return { ok: true };
}

/** Resolve / reopen a queue note once the issue is checked. */
export async function setQueueNoteStatus(formData: FormData): Promise<RecordResult> {
  const id = Number(formData.get("id"));
  const status = String(formData.get("status") ?? "");
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid id." };
  if (status !== "open" && status !== "resolved") return { ok: false, error: "Invalid status." };
  const note = await prisma.queueNote.findUnique({ where: { id } });
  if (!note) return { ok: false, error: "Note not found." };
  const guard = await requireDeptEdit(note.dept);
  if (guard.error) return { ok: false, error: guard.error };
  await prisma.queueNote.update({ where: { id }, data: { status } });
  revalidatePath("/worklist/cut");
  revalidatePath("/worklist/welding");
  revalidatePath("/worklist/shotblast");
  revalidatePath("/worklist/painting");
  return { ok: true };
}
