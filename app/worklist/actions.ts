"use server";

import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { isItem, isDept, deptLabel } from "@/lib/domain/constants";
import { parseISODate, toISODate } from "@/lib/domain/dates";
import { findPlanForDate } from "@/lib/domain/findPlan";
import { getPlanWindows, getSettings } from "@/lib/server/data";
import { ChainRefused, checkOutputChain, lockOrder, lockOrders, recheckChainLocked, sameTotal } from "@/lib/server/outputGuard";
import { groupHoldRefusal, heldNote, holdRefusal, isOnHold } from "@/lib/domain/hold";
import { requireDeptEdit, requirePerm } from "@/lib/server/auth";
import { TRACKER_EDIT_ALL, ledgerPermKey, trackerPermKey } from "@/lib/domain/permissions";
import { DELIVERED_STAGE, floorOnlyRefusal, isClosingStage, stageItemError } from "@/lib/domain/constants";
import { aheadInFillOrder, groupShownTotal, groupTotal, heldMembers, loadGroupMembers, memberAt, spreadGroupChange } from "@/lib/server/groupRecord";
import { outOfOrderError, outOfOrderNote, type Ahead } from "@/lib/domain/groupSpread";
import { readBase, shownStageTotal, staleTotalError, typedOnFloor } from "@/lib/domain/trackerEdit";
import { LV_PRESS, LV_STAGES, lvStageAt } from "@/lib/domain/lv";
import { isLvItem, isPressItem, pressRefusalOn } from "@/lib/domain/meterBox";
import { userMessage } from "@/lib/server/errors";
import { takeBackRecorded } from "@/lib/server/takeBack";
import { mirrorLedgerToCloseoutLog } from "@/lib/server/closeoutMirror";
import { getDatedSlot } from "@/lib/server/recordingSlot";
import { assertDayHolds, dayHoldsOf } from "@/lib/server/importFiles";
import { getStageSlot, pickedShift } from "@/lib/server/stageSlot";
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
// closing (a transformer's delivery, an LV painting) writes its own row on the Close-out log.
const RECORD_PATHS = ["/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/worklist/delivered", "/handover", "/", "/tracker", "/trace", "/closeout"];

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
    // a photo's rows, read by the AI and checked in the Plan Tracker's popup
    // (app/tracker/photoActions.ts), and the daily report's lines, read off the
    // uploaded Excel and checked the same way (app/tracker/sheetActions.ts),
    // say so on the Daily log
    const fromPhoto = formData.get("source") === "photo";
    const fromSheet = formData.get("source") === "sheet";
    const source = fromPhoto ? "photo" : fromSheet ? "sheet" : "worklist";
    // an import's line that only brings the day's total up to the report's
    // figure (lib/domain/importGuard.ts): what the day must still hold when it
    // is written, judged under the order's lock, and what its row says of it
    const dayHolds = fromPhoto || fromSheet ? dayHoldsOf(formData) : null;
    const importNote = fromPhoto || fromSheet ? String(formData.get("importNote") ?? "").trim().slice(0, 200) : "";

    if (!parseISODate(dateStr)) return { ok: false, error: "Invalid date." };
    // An LV panel recorded under a bay: the fabrication bay's punches punch
    // it, so a panel recorded under "Cut" is punching; the other bays keep
    // their names. The row's own key records it — a panel's the LV stage's,
    // never the transformer bay's.
    const lvPanel = isLvItem(item); // a panel, a whole meter box or one of its parts
    if (lvPanel) dept = lvStageAt(dept) ?? dept;
    // the press is punching's second step, on the parts that take it — named
    // outright (the assistant's dated rows), never by a card: a bay is a stage
    const press = lvPanel && dept === LV_PRESS;
    if (press && !isPressItem(item)) return { ok: false, error: pressRefusalOn(mo || bom, item) };
    // the daily report also names what a transformer's components were delivered,
    // behind Delivered's own key (ledgerPermKey)
    const delivered = fromSheet && !lvPanel && dept === DELIVERED_STAGE;
    if (lvPanel ? !press && !(LV_STAGES as readonly string[]).includes(dept) : !isDept(dept) && !delivered) return { ok: false, error: "Invalid department." };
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

    // the day the pieces count on: the day said, else today; the shift the person picked
    // (lib/domain/recordingSlot.ts)
    const picked = pickedShift(formData, dept);
    if ("error" in picked) return { ok: false, error: picked.error };
    const { shift } = picked;
    const { date, dayISO } = await getDatedSlot(dateStr);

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
      if (dayHolds !== null) {
        // an import's top-up: the day still holds what the import read, or someone saved the same report meanwhile
        await lockOrder(tx, mo);
        await assertDayHolds(tx, { dayISO, dept, item, mo }, dayHolds, shift);
      }
      await recheckChainLocked(tx, { dept, bom, mo, item, qty });
      const ledger = await tx.handoverEntry.create({
        data: { date, shift, dept, bom, mo, item, qty, planNo, source, note: [fromPhoto ? "read from a photo by the AI, checked before saving" : fromSheet ? "read from the daily report (Excel), checked before saving" : "", importNote, fill.note ?? ""].filter(Boolean).join(" · ") || null, createdBy: guard.user?.name ?? null },
      });
      // a closing (a transformer's delivery, an LV painting) gets its row on the Close-out log
      await mirrorLedgerToCloseoutLog(tx, ledger, guard.user?.name ?? null);
      return { ledgerId: ledger.id };
    });
    for (const p of RECORD_PATHS) revalidatePath(p);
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
 *  correction — a negative row, or on a closing (Delivered; Painting and the
 *  core's Shot Blast, whose older rows are on the log) the order's own rows
 *  lowered so its Close-out row follows. Either way the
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
    // every stage — Fabrication and Delivered with the rest — is recorded on
    // its own Floor page: the Plan Tracker only reads
    // the Plan Tracker's cells type a total behind their own key (tracker.editAll)
    const onFloor = typedOnFloor(formData);
    const onTracker = !onFloor && formData.get("source") === "tracker";
    if (!onFloor && !onTracker) return { ok: false, error: floorOnlyRefusal(dept) };
    const guard = await requirePerm(onFloor ? trackerPermKey(dept) : TRACKER_EDIT_ALL);
    if (guard.error) return { ok: false, error: guard.error };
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
    const picked = pickedShift(formData, dept);
    if ("error" in picked) return { ok: false, error: picked.error };
    const { shift } = picked;
    const { date: today } = await getStageSlot(dept);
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
      // a delivery is the transformer's closing: it gets its row on the Close-out log, on this MO
      await mirrorLedgerToCloseoutLog(tx, ledger, by);
    });
    for (const p of RECORD_PATHS) revalidatePath(p);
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
    // a photo's row naming a BOM (app/tracker/photoActions.ts): pieces to add,
    // on the day the person picked, spread as the merged row spreads them —
    // the weekly plans' MOs first, the oldest week first
    const fromPhoto = source === "photo";
    // a photo's row that only brings the day's total up to the sheet's figure (lib/domain/importGuard.ts)
    const dayHolds = fromPhoto ? dayHoldsOf(formData) : null;
    const importNote = fromPhoto ? String(formData.get("importNote") ?? "").trim().slice(0, 200) : "";
    if (!isDept(dept) && !(fromTracker && dept === DELIVERED_STAGE)) return { ok: false, error: "Invalid department." };
    // the Plan Tracker's merged row types a total behind its own key (tracker.editAll)
    const guard = source === "tracker" ? await requirePerm(TRACKER_EDIT_ALL) : fromTracker ? await requirePerm(trackerPermKey(dept)) : await requireDeptEdit(dept);
    if (guard.error) return { ok: false, error: guard.error };
    const by = guard.user?.name ?? null;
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
      if (fromPhoto && delta < 0) return { ok: false, error: "A photo's row adds pieces — take back a mistake on the tracker." };
      const stage = weeklyStageOfDept(dept, item);
      if (fromPhoto && list.length > 1 && stage) weekNeeds = (await getWeekPlansAsking(list.map((m) => m.mo))).map((days) => weeklyNeedByMo(days, item, stage));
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
    // the day the record counts on (a photo's: the day the person picked); plan = whichever plan covers that day (same as tracker cells)
    const picked = pickedShift(formData, dept);
    if ("error" in picked) return { ok: false, error: picked.error };
    const { shift } = picked;
    const { date: today } = fromPhoto ? await getDatedSlot(String(formData.get("date") ?? "")) : await getStageSlot(dept);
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
      // a photo's top-up: the day still holds what the photo's read found
      if (dayHolds !== null) await assertDayHolds(tx, { dayISO: toISODate(today), dept, item, bom, mos }, dayHolds, shift);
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
            source: fromTracker || fromPhoto ? source : "worklist",
            note: [
              fromPhoto ? "read from a photo by the AI, checked before saving" : "",
              importNote,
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
    return { ok: true };
  } catch (e) {
    return refusal(e, "save the output");
  }
}
