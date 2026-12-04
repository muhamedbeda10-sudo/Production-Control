"use server";

import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/server/auth";
import { findPlanForDate } from "@/lib/domain/findPlan";
import { getPlanWindows, getSettings } from "@/lib/server/data";
import { getStageSlot, pickedShift } from "@/lib/server/stageSlot";
import { getDatedSlot } from "@/lib/server/recordingSlot";
import { assertDayHolds, dayHoldsOf } from "@/lib/server/importFiles";
import { parseISODate } from "@/lib/domain/dates";
import { spreadOverGroup } from "@/lib/domain/groupSpread";
import { fillOrderedMos } from "@/lib/server/groupRecord";
import { settleLvBoxRows, takeBackRecorded } from "@/lib/server/takeBack";
import { mirrorLedgerToCloseoutLog } from "@/lib/server/closeoutMirror";
import { readBase, shownStageTotal, staleTotalError, typedOnFloor } from "@/lib/domain/trackerEdit";
import { LV_ITEM, LV_PRESS, LV_STAGES, isLvChainStage, isLvFloorStage, isLvStep, lvFloorOnlyRefusal, lvPermKey, type LvStage, type LvStep } from "@/lib/domain/lv";
import { isClosingStage } from "@/lib/domain/constants";
import { LV_PART_ITEMS, MB_PART_ITEM, isLvItem, isMbKindOverride, isPressItem, lvItemLabel, lvUnitChainError, lvUnitGroupMembers, lvUnitRequired, lvUnitStage, mbKindOf, partsOf, pressRefusalOn } from "@/lib/domain/meterBox";
import { TRACKER_EDIT_ALL, linePermKey } from "@/lib/domain/permissions";
import { readLvUnit } from "@/lib/server/lvUnit";
import { UserError, userMessage } from "@/lib/server/errors";
import { lockOrder, lockOrders } from "@/lib/server/outputGuard";
import { groupHoldRefusal, heldNote, holdRefusal } from "@/lib/domain/hold";

// Recording an LV panel's stages: punching (and the press) from its tracker,
// bending from the tracker or its Floor page, painting from its Floor page
// (`source` "floor") — on what the stage before handed over. The same shape as the
// transformer tracker's cells: type the NEW total, the difference lands in
// today's daily log under the stage's name and the panel's item code, a
// lower total is a negative correction — on Painting, the panel's closing,
// its Close-out row follows (recordDelta) — and the chain guard refuses what
// the stages before or after would contradict. The guard reads and judges
// inside the transaction that writes, behind a lock on the order, so two
// records on one MO at once cannot both pass against the same totals.

const PATHS = ["/tracker", "/handover", "/", "/worklist/punching", "/worklist/bending", "/worklist/shotblast", "/worklist/painting", "/closeout"];

interface Result { ok: boolean; error?: string }

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** A refusal judged inside the transaction — the sentence the person sees.
 *  Thrown to roll the transaction back, caught to hand the sentence out. */
class LvRefused extends UserError {}

/** The item a record goes on: the panel or whole box (PNL), or one part of a
 *  meter box. Null when it is neither. */
function itemOf(formData: FormData): string | null {
  const item = String(formData.get("item") ?? "").trim().toUpperCase() || LV_ITEM;
  return isLvItem(item) ? item : null;
}

/** The day and shift a record made now counts on (the night shift's is
 *  typed the next morning — lib/domain/recordingSlot.ts), and that day's plan
 *  bucket, the way every tracker record is filed (Delivered: today, no shift). */
async function todaysPlan(stage: LvStep): Promise<{ today: Date; planNo: number }> {
  const { date: today } = await getStageSlot(stage);
  const [windows, settings] = await Promise.all([getPlanWindows(), getSettings()]);
  const planNo = findPlanForDate(windows, today, settings.leadCut) ?? (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
  await prisma.plan.upsert({ where: { planNo }, create: { planNo, startDate: today }, update: {} });
  return { today, planNo };
}

function writeDelta(tx: Tx, a: { mo: string; bom: string; item: string; stage: LvStep; delta: number; from: number; today: Date; shift: string | null; planNo: number; by: string | null; onFloor: boolean; photo?: boolean; sheet?: boolean; importNote?: string }) {
  const read = a.photo ? "read from a photo by the AI, checked before saving" : a.sheet ? "read from the daily report (Excel), checked before saving" : "";
  return tx.handoverEntry.create({
    data: {
      date: a.today, shift: a.shift, dept: a.stage, bom: a.bom, mo: a.mo, item: a.item, qty: a.delta, planNo: a.planNo, source: a.photo ? "photo" : a.sheet ? "sheet" : a.onFloor ? "floor" : "tracker",
      // an import's row says where it was read and, when the day already held pieces, what it added (lib/domain/importGuard.ts)
      note: read ? [read, a.importNote ?? ""].filter(Boolean).join(" · ") : a.delta < 0 ? `${a.onFloor ? "floor" : "tracker"} correction: total ${a.from} → ${a.from + a.delta}` : null,
      createdBy: a.by,
    },
  });
}

/** One order's difference at a stage, written with what follows it on the
 *  Close-out log. More of a closing (a painting) is born there as its row
 *  (mirrorLedgerToCloseoutLog). A closing taken back must take its Close-out row with
 *  it: on an order made in one piece its own painting records are lowered,
 *  newest first, and each one's Close-out row follows (takeBackRecorded); on an
 *  order made part by part the painted came from whole-box rows and part
 *  rows alike and its Close-out rows count boxes, so the correction is written as
 *  its own row, as on every other stage, and the boxes the log has closed are
 *  brought down to those still painted in full (settleLvBoxRows). Either
 *  refuses — thrown — what only rows marked Done would give up. */
async function recordDelta(tx: Tx, a: Parameters<typeof writeDelta>[1], byParts: boolean): Promise<void> {
  const takesBackClosing = a.delta < 0 && isClosingStage(a.stage, a.item);
  if (takesBackClosing && !byParts) {
    await takeBackRecorded(tx, { dept: a.stage, mo: a.mo, item: a.item, qty: -a.delta, by: a.by, on: a.onFloor ? "the Floor" : "the Plan Tracker" });
    return;
  }
  const ledger = await writeDelta(tx, a);
  if (takesBackClosing) await settleLvBoxRows(tx, a.mo);
  else await mirrorLedgerToCloseoutLog(tx, ledger, a.by);
}

/** One LV order — a panel, a whole meter box or one of its parts — one
 *  stage: the new cumulative total. A part pressed after its punch takes its
 *  press the same way, as punching's second step (LV_PRESS). */
export async function recordLvTotal(formData: FormData): Promise<Result> {
  try {
    const stage = String(formData.get("stage") ?? "");
    const mo = String(formData.get("mo") ?? "").trim();
    const newTotal = Number(formData.get("total"));
    const item = itemOf(formData);
    if (!isLvStep(stage)) return { ok: false, error: "Invalid stage." };
    if (!item) return { ok: false, error: "Invalid part." };
    // every stage is recorded on its own Floor page — the press on Punching's —
    // or typed on the LV Plan Tracker behind its own key (tracker.editAll),
    // the panels' Delivered with them
    const onFloor = typedOnFloor(formData) && (isLvFloorStage(stage) || stage === LV_PRESS);
    const onTracker = !onFloor && formData.get("source") === "tracker";
    if (!onFloor && !onTracker) return { ok: false, error: lvFloorOnlyRefusal(stage) };
    const guard = await requirePerm(onFloor ? lvPermKey(stage) : TRACKER_EDIT_ALL);
    if (guard.error) return { ok: false, error: guard.error };
    // the press is a part's own step — never a panel's, a whole box's or another part's
    if (stage === LV_PRESS && !isPressItem(item)) return { ok: false, error: pressRefusalOn(mo, item) };
    if (!mo) return { ok: false, error: "Missing MO." };
    if (!Number.isInteger(newTotal) || newTotal < 0) return { ok: false, error: "Enter a whole number ≥ 0." };

    const picked = pickedShift(formData, stage);
    if ("error" in picked) return { ok: false, error: picked.error };
    const { shift } = picked;
    const { today, planNo } = await todaysPlan(stage);
    await prisma.$transaction(async (tx) => {
      await lockOrder(tx, mo);
      const cur = await readLvUnit(tx, mo);
      if (!cur) throw new LvRefused(`${mo} is not an LV panel order — refresh the page.`);
      // on hold: its cells take no total, up or down, until it is released
      if (cur.hold.onHold) throw new LvRefused(holdRefusal(mo));
      if (item !== LV_ITEM && !cur.parts?.some((p) => p.item === item)) throw new LvRefused(`${mo} is not made of ${lvItemLabel(item)} — refresh the page.`);
      const from = lvUnitStage(cur, item, stage);
      const stale = staleTotalError(readBase(formData.get("base")), shownStageTotal(from, lvUnitRequired(cur, item)));
      if (stale) throw new LvRefused(stale);
      const delta = newTotal - from;
      if (delta === 0) throw new LvRefused(`Nothing changed — the total is already ${from}.`);
      const chain = lvUnitChainError(cur, item, stage, delta, mo, cur.kind);
      if (chain) throw new LvRefused(chain);

      await recordDelta(tx, { mo, bom: cur.bom, item, stage, delta, from, today, shift, planNo, by: guard.user?.name ?? null, onFloor }, !!cur.parts);
      return delta;
    });
    for (const p of PATHS) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    return { ok: false, error: userMessage(e, "save the total") };
  }
}

/** A merged BOM row: the new group total, spread over its MOs in the order
 *  shown — each filled to its own room before the next, a reduction off the
 *  last first — and refused whole when it does not fit. */
export async function recordLvGroupTotal(formData: FormData): Promise<Result> {
  try {
    const stage = String(formData.get("stage") ?? "");
    const bom = String(formData.get("bom") ?? "").trim();
    const mos = [...new Set(String(formData.get("mos") ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
    const newTotal = Number(formData.get("total"));
    if (!isLvChainStage(stage)) return { ok: false, error: "Invalid stage." };
    // a merged row's total was the LV Plan Tracker's, which only reads now:
    // every stage is recorded on its Floor page, order by order
    const onFloor = typedOnFloor(formData) && isLvFloorStage(stage);
    if (!onFloor) return { ok: false, error: lvFloorOnlyRefusal(stage) };
    const guard = await requirePerm(lvPermKey(stage));
    if (guard.error) return { ok: false, error: guard.error };
    if (!bom || mos.length === 0) return { ok: false, error: "The group has no MOs to distribute over." };
    if (!Number.isInteger(newTotal) || newTotal < 0) return { ok: false, error: "Enter a whole number ≥ 0." };

    const picked = pickedShift(formData, stage);
    if ("error" in picked) return { ok: false, error: picked.error };
    const { shift } = picked;
    const { today, planNo } = await todaysPlan(stage);
    await prisma.$transaction(async (tx) => {
      // every MO's lock, always in the same order — two groups that share MOs
      // then queue behind each other instead of deadlocking
      await lockOrders(tx, mos);
      const states: { mo: string; cur: Awaited<ReturnType<typeof readLvUnit>> }[] = [];
      // filled down the plan sheet, top to bottom, whatever order the screen sent
      for (const mo of await fillOrderedMos(tx, mos)) states.push({ mo, cur: await readLvUnit(tx, mo) });
      if (states.some((s) => !s.cur || s.cur.bom !== bom)) throw new LvRefused("An MO in the group is no longer on this BOM — refresh the page.");
      const rows = states.map((s) => ({ ...s.cur!, mo: s.mo }));
      // the orders on hold take no part in the spread (lvUnitGroupMembers)
      const onHold = rows.filter((r) => r.hold.onHold).map((r) => r.mo);
      const allHeld = groupHoldRefusal(bom, rows.map((r) => r.mo), onHold);
      if (allHeld) throw new LvRefused(allHeld);
      const current = rows.reduce((sum, r) => sum + lvUnitStage(r, LV_ITEM, stage), 0);
      const shown = rows.reduce((sum, r) => sum + shownStageTotal(lvUnitStage(r, LV_ITEM, stage), r.state.required), 0);
      const stale = staleTotalError(readBase(formData.get("base")), shown);
      if (stale) throw new LvRefused(stale);
      const delta = newTotal - current;
      if (delta === 0) throw new LvRefused(`Nothing changed — the group total is already ${current}.`);

      // a meter box made part by part takes the group's figure whole — every
      // part at once, as far as its tightest part allows
      const spread = spreadOverGroup(lvUnitGroupMembers(rows, stage), delta);
      if (spread.left > 0) {
        throw new LvRefused((delta > 0
          ? `Only ${current + spread.fits} fit — the ${rows.length} MOs have no more room at ${stage.toLowerCase()} (the stage before it, or the order quantity, is the limit).`
          : `Only ${current - spread.fits} can be taken back — the rest already went on to the next stage.`) + heldNote(onHold));
      }

      for (const a of spread.alloc) {
        const r = rows.find((x) => x.mo === a.mo)!;
        await recordDelta(tx, { mo: a.mo, bom, item: LV_ITEM, stage, delta: a.qty, from: lvUnitStage(r, LV_ITEM, stage), today, shift, planNo, by: guard.user?.name ?? null, onFloor }, !!r.parts);
      }
      return delta;
    }, { timeout: 30_000 }); // a merged row locks and reads every member first
    for (const p of PATHS) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    return { ok: false, error: userMessage(e, "save the total") };
  }
}

/** A photo's row on the LV tracker (app/tracker/photoActions.ts): pieces
 *  made at one stage, on the day the person picked, on one order or spread
 *  over a BOM's open orders exactly as the merged row spreads them — filled
 *  down the plan sheet, each to its own room before the next, the orders on
 *  hold left out — and refused whole when they do not fit. */
export async function recordLvPhotoOutput(formData: FormData): Promise<Result> {
  try {
    const raw = String(formData.get("stage") ?? "");
    const bom = String(formData.get("bom") ?? "").trim();
    const mos = [...new Set(String(formData.get("mos") ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
    const qty = Number(formData.get("qty"));
    const dayISO = String(formData.get("date") ?? "");
    if (!(LV_STAGES as readonly string[]).includes(raw)) return { ok: false, error: "Invalid stage." };
    const stage = raw as LvStage;
    const guard = await requirePerm(lvPermKey(stage));
    if (guard.error) return { ok: false, error: guard.error };
    if (!bom || mos.length === 0) return { ok: false, error: "No order to record on." };
    if (!Number.isInteger(qty) || qty <= 0) return { ok: false, error: "Enter the pieces made (a whole number above 0)." };
    if (!parseISODate(dayISO)) return { ok: false, error: "Pick the day." };
    // a row that only brings the day's total up to the sheet's figure (lib/domain/importGuard.ts)
    const dayHolds = dayHoldsOf(formData);
    const importNote = String(formData.get("importNote") ?? "").trim().slice(0, 200);

    const picked = pickedShift(formData, stage);
    if ("error" in picked) return { ok: false, error: picked.error };
    const { shift } = picked;
    const { date: today } = await getDatedSlot(dayISO);
    const [windows, settings] = await Promise.all([getPlanWindows(), getSettings()]);
    const planNo = findPlanForDate(windows, today, settings.leadCut) ?? (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
    await prisma.plan.upsert({ where: { planNo }, create: { planNo, startDate: today }, update: {} });
    const by = guard.user?.name ?? null;
    await prisma.$transaction(async (tx) => {
      await lockOrders(tx, mos);
      // the day still holds what the photo's read found, or someone saved the same sheet meanwhile
      // (a row naming one MO is judged on that order, one naming a BOM on the BOM's orders)
      await assertDayHolds(tx, formData.get("dayScope") === "mo" && mos.length === 1 ? { dayISO, dept: stage, item: LV_ITEM, mo: mos[0] } : { dayISO, dept: stage, item: LV_ITEM, bom, mos }, dayHolds, shift);
      const rows: (NonNullable<Awaited<ReturnType<typeof readLvUnit>>> & { mo: string })[] = [];
      for (const mo of await fillOrderedMos(tx, mos)) {
        const cur = await readLvUnit(tx, mo);
        if (!cur || cur.bom !== bom) throw new LvRefused(`${mo} is not an LV order of ${bom} any more — read the photo again.`);
        rows.push({ ...cur, mo });
      }
      const onHold = rows.filter((r) => r.hold.onHold).map((r) => r.mo);
      if (rows.length === 1 && onHold.length === 1) throw new LvRefused(holdRefusal(rows[0].mo));
      const allHeld = groupHoldRefusal(bom, rows.map((r) => r.mo), onHold);
      if (allHeld) throw new LvRefused(allHeld);
      const spread = spreadOverGroup(lvUnitGroupMembers(rows, stage), qty);
      if (spread.left > 0) {
        throw new LvRefused(`Only ${spread.fits} fit${rows.length > 1 ? ` across the ${rows.length} orders of ${bom}` : ` on ${rows[0].mo}`} at ${stage.toLowerCase()} (the stage before it, or the order quantity, is the limit) — nothing was saved.${heldNote(onHold)}`);
      }
      for (const a of spread.alloc) {
        const r = rows.find((x) => x.mo === a.mo)!;
        await recordDelta(tx, { mo: a.mo, bom, item: LV_ITEM, stage, delta: a.qty, from: lvUnitStage(r, LV_ITEM, stage), today, shift, planNo, by, onFloor: false, photo: true, importNote }, !!r.parts);
      }
      return spread.alloc;
    }, { timeout: 30_000 });
    for (const p of PATHS) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    return { ok: false, error: userMessage(e, "save the output") };
  }
}

/** Whether an LV order is made part by part, and what it is — the planner's
 *  say over what its product names: "D" double, "S" single meter box, "U" a
 *  USS panel (skid + case), "N" one piece, "" back to the product. An order whose parts
 *  already carry records cannot go back to one piece: those records would
 *  stop counting. */
export async function setMeterBoxKind(formData: FormData): Promise<Result> {
  try {
    const guard = await requirePerm(linePermKey("LV", "status"));
    if (guard.error) return { ok: false, error: guard.error };
    const mo = String(formData.get("mo") ?? "").trim();
    const raw = String(formData.get("kind") ?? "").trim().toUpperCase();
    if (!mo) return { ok: false, error: "Missing MO." };
    if (raw !== "" && !isMbKindOverride(raw)) return { ok: false, error: "Pick Double, Single, USS (skid + case), One piece or By product." };
    const next = raw === "" ? null : raw;

    await prisma.$transaction(async (tx) => {
      await lockOrder(tx, mo);
      const order = await tx.masterOrder.findUnique({ where: { mo }, select: { line: true, family: true, product: true, mbKind: true } });
      if (!order || order.line !== "LV") throw new LvRefused(`${mo} is not an LV order — refresh the page.`);
      if ((order.mbKind ?? null) === next) throw new LvRefused("Nothing changed.");
      // a meter box is made of a meter box's parts, a panel of a USS panel's
      if ((next === "D" || next === "S") && order.family !== "MB") throw new LvRefused(`${mo} is a panel, not a meter box.`);
      if (next === "U" && order.family === "MB") throw new LvRefused(`${mo} is a meter box, not a USS panel.`);
      // the records already on its parts must still count: a part the new
      // choice does not make (one piece, or a meter box's parts on a USS
      // panel) would drop out of every figure
      const kind = mbKindOf({ ...order, mbKind: next });
      const keeps = kind ? partsOf(kind).map((p) => MB_PART_ITEM[p]) : [];
      const partRows = await tx.handoverEntry.count({ where: { mo, item: { in: LV_PART_ITEMS.filter((i) => !keeps.includes(i)) } } });
      if (partRows > 0) throw new LvRefused(`${mo} has ${partRows} record(s) on parts it would no longer be made of — it stays as it is. Correct those records on the Daily log first.`);
      await tx.masterOrder.update({ where: { mo }, data: { mbKind: next } });
    });
    for (const p of PATHS) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    return { ok: false, error: userMessage(e, "change how the order is made") };
  }
}

/** A daily report's line on the LV line (app/tracker/sheetActions.ts):
 *  pieces made of one part — or of the whole panel or box — at one step
 *  (the press included, on the parts pressed after their punch), on one MO,
 *  on the report's day. The chain is judged as the order's Floor page judges
 *  it (lvUnitChainError), under the order's lock. */
export async function recordLvSheetOutput(formData: FormData): Promise<Result> {
  try {
    const stage = String(formData.get("stage") ?? "");
    const mo = String(formData.get("mo") ?? "").trim();
    const qty = Number(formData.get("qty"));
    const dayISO = String(formData.get("date") ?? "");
    const item = itemOf(formData);
    if (!isLvStep(stage) || stage === "Delivered") return { ok: false, error: "Invalid stage." };
    if (!item) return { ok: false, error: "Invalid part." };
    const guard = await requirePerm(lvPermKey(stage));
    if (guard.error) return { ok: false, error: guard.error };
    if (stage === LV_PRESS && !isPressItem(item)) return { ok: false, error: pressRefusalOn(mo, item) };
    if (!mo) return { ok: false, error: "Missing MO." };
    if (!Number.isInteger(qty) || qty <= 0) return { ok: false, error: "Enter the pieces made (a whole number above 0)." };
    if (!parseISODate(dayISO)) return { ok: false, error: "Pick the day." };
    // a line that only brings the day's total up to the report's figure (lib/domain/importGuard.ts)
    const dayHolds = dayHoldsOf(formData);
    const importNote = String(formData.get("importNote") ?? "").trim().slice(0, 200);

    const picked = pickedShift(formData, stage);
    if ("error" in picked) return { ok: false, error: picked.error };
    const { shift } = picked;
    const { date: today } = await getDatedSlot(dayISO);
    const [windows, settings] = await Promise.all([getPlanWindows(), getSettings()]);
    const planNo = findPlanForDate(windows, today, settings.leadCut) ?? (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
    await prisma.plan.upsert({ where: { planNo }, create: { planNo, startDate: today }, update: {} });
    await prisma.$transaction(async (tx) => {
      await lockOrder(tx, mo);
      // the day still holds what the report's read found, or someone saved the same report meanwhile
      await assertDayHolds(tx, { dayISO, dept: stage, item, mo }, dayHolds, shift);
      const cur = await readLvUnit(tx, mo);
      if (!cur) throw new LvRefused(`${mo} is not an LV panel order — read the sheet again.`);
      if (cur.hold.onHold) throw new LvRefused(holdRefusal(mo));
      if (item !== LV_ITEM && !cur.parts?.some((p) => p.item === item)) throw new LvRefused(`${mo} is not made of ${lvItemLabel(item)}.`);
      const from = lvUnitStage(cur, item, stage);
      const chain = lvUnitChainError(cur, item, stage, qty, mo, cur.kind);
      if (chain) throw new LvRefused(chain);
      await recordDelta(tx, { mo, bom: cur.bom, item, stage, delta: qty, from, today, shift, planNo, by: guard.user?.name ?? null, onFloor: false, sheet: true, importNote }, !!cur.parts);
    });
    for (const p of PATHS) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    return { ok: false, error: userMessage(e, "save the output") };
  }
}
