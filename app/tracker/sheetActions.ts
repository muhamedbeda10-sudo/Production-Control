"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentUser, requirePerm } from "@/lib/server/auth";
import { recordOutput } from "@/app/worklist/actions";
import { recordLvSheetOutput } from "@/app/lv/actions";
import { dailyOrders, dailyRightsOf } from "@/lib/server/dailySheet";
import { getPlanWindows, getSettings, getShiftHours } from "@/lib/server/data";
import { findPlanForDate } from "@/lib/domain/findPlan";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";
import { isItem } from "@/lib/domain/constants";
import { SHIFT_REQUIRED, recordShift, recordsShift } from "@/lib/domain/recordingSlot";
import { isRosterDept } from "@/lib/domain/shifts";
import { shiftPermKey } from "@/lib/domain/permissions";
import {
  DAILY_SHEET_MAX_ROWS, attendanceIssue, dailyLvIssue, dailyLvScope, dailyTrIssue, dailyTrScope, isDailyLvStep, isDailyTrDept, lvSaveOrder, matchDailyOrder, trSaveOrder,
  type DailyLvStep, type DailyTrDept,
} from "@/lib/domain/dailySheet";
import { writeDeptDay } from "@/lib/server/deptAttendance";
import { dayRecordedRows, noteImport, ownImportIds, priorImports, sealedFileRef } from "@/lib/server/importFiles";
import { addOnTopRefusal, createTopUp, onDayOf, recordedOn, topUpNote, type DayScope, type TopUpLine } from "@/lib/domain/importGuard";
import { userMessage } from "@/lib/server/errors";
import type { Item } from "@/lib/domain/constants";

// The daily report's lines as the person checked them in the Plan Tracker's
// popup (components/DailySheetImport.tsx), each saved on its own, on the
// report's day, behind its own key:
//   - a transformer line through the Floor's own write (recordOutput: the
//     hold, the chain, the order's lock), Delivered behind Delivered's key —
//     an order's stages in pipeline order, so the day's welding lands after
//     the day's fabrication;
//   - an LV line on its MO, part and step (recordLvSheetOutput);
//   - a department's attendance, its day as a whole (lib/server/deptAttendance.ts,
//     source "sheet") — the same figures the Shifts tab types by hand.
// A line refused keeps its reason; the lines saved before it stand.
//
// A production line ADDS pieces, so the same report saved twice would count
// twice. It does not (lib/domain/importGuard.ts): a line only brings the
// day's total for its MO, item and stage up to the report's own figure — the
// pieces the day already holds, from this file, another copy of it or the
// Floor, are not added again, and a report half saved is finished from the
// same file. "Add on top" (`onDay` "add") adds them all on purpose; on a file
// already saved from, that is an admin's alone. Every save is kept with the
// file's hash (ImportFile), so the file picked again says who saved it.

export interface SheetTrSave { key: string; mo: string; item: string; dept: string; qty: number }
export interface SheetLvSave { key: string; mo: string; item: string; step: string; qty: number }
export interface SheetAttSave { key: string; dept: string; roster: number | null; present: number; absent: number | null; overtime: number }
export interface SheetSaveResult {
  key: string;
  ok: boolean;
  error?: string;
  note?: string;
  /** The pieces the line added — 0 when the day already held them. */
  added?: number;
}
/** The report's lines already saved from this popup: part of the report's totals, already in the day's figures. */
export interface SheetDone { tr?: Omit<SheetTrSave, "key">[]; lv?: Omit<SheetLvSave, "key">[] }

const nOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : NaN);

export async function saveDailySheet(input: {
  dayISO: string; tr: SheetTrSave[]; lv: SheetLvSave[]; attendance: SheetAttSave[];
  /** The file the lines were read from: its hash as the read gave it, its name, and the row an earlier save of this popup made. */
  file?: unknown;
  /** "add": the lines go on top of what the day holds; else only what the day does not hold yet. */
  onDay?: string;
  done?: SheetDone;
  /** The shift the report's production lines go on (day | night), picked by the person (spec #130). */
  shift?: string;
}): Promise<{ ok: boolean; error?: string; results: SheetSaveResult[]; importId?: number | null }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page.", results: [] };
  const dayISO = String(input?.dayISO ?? "");
  const date = parseISODate(dayISO);
  if (!date) return { ok: false, error: "Pick the report's day.", results: [] };
  if (dayISO > factoryDayISO(new Date())) return { ok: false, error: "The day is after today — a report is recorded on the day it covers.", results: [] };
  const tr = Array.isArray(input.tr) ? input.tr : [];
  const lv = Array.isArray(input.lv) ? input.lv : [];
  const att = Array.isArray(input.attendance) ? input.attendance : [];
  if (tr.length + lv.length + att.length === 0) return { ok: false, error: "Nothing to save.", results: [] };
  if (tr.length > DAILY_SHEET_MAX_ROWS || lv.length > DAILY_SHEET_MAX_ROWS || att.length > 50) return { ok: false, error: `At most ${DAILY_SHEET_MAX_ROWS} lines of each kind at once.`, results: [] };
  // every production line carries the shift picked; the attendance and a delivery need none
  const shift = recordShift(input.shift);
  if (!shift && [...tr.map((x) => String(x?.dept ?? "")), ...lv.map((x) => String(x?.step ?? ""))].some(recordsShift)) return { ok: false, error: SHIFT_REQUIRED, results: [] };

  // the file, and whether it was saved from before (this popup's own earlier save aside)
  const onDay = onDayOf(input.onDay);
  const file = sealedFileRef(input.file, user.id);
  const own = file ? await ownImportIds("daily-sheet", [file], user.id) : [];
  const prior = file ? (await priorImports("daily-sheet", [file.sha256], own)).get(file.sha256) ?? [] : [];
  const onTop = addOnTopRefusal(prior, { isAdmin: user.isAdmin, onDay }, "report");
  if (onTop) return { ok: false, error: onTop, results: [] };

  const rights = dailyRightsOf(user);
  const [orders, windows, settings, hrs, recorded] = await Promise.all([dailyOrders(), getPlanWindows(), getSettings(), getShiftHours(), dayRecordedRows([dayISO])]);
  // the plan the day falls in — as a tracker cell's (ahead-of-plan work falls
  // back to the newest plan, then the setup bucket 0)
  const planNo = findPlanForDate(windows, date, settings.leadCut) ?? (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
  const results: SheetSaveResult[] = [];

  // the lines that can be saved, in the order they are (an order's stages in pipeline order), each with
  // what it records on — then what each adds once the day's own pieces are counted
  const trRows = trSaveOrder(tr.map((x) => ({ key: String(x?.key ?? ""), mo: String(x?.mo ?? "").trim(), item: String(x?.item ?? "").toUpperCase(), dept: String(x?.dept ?? ""), qty: Number(x?.qty) })))
    .map((r) => ({ ...r, issue: !isItem(r.item) || !isDailyTrDept(r.dept) ? "Pick the component and the stage." : dailyTrIssue({ mo: r.mo, item: r.item as Item, dept: r.dept as DailyTrDept, qty: r.qty }, orders.tr, rights.tr) }));
  const lvRows = lvSaveOrder(lv.map((x) => ({ key: String(x?.key ?? ""), mo: String(x?.mo ?? "").trim(), item: String(x?.item ?? "").toUpperCase(), step: String(x?.step ?? ""), qty: Number(x?.qty) })))
    .map((r) => ({ ...r, issue: !isDailyLvStep(r.step) ? "Pick the stage." : dailyLvIssue({ mo: r.mo, item: r.item, step: r.step as DailyLvStep, qty: r.qty }, orders.lv, rights.lv) }));
  const trLine = (r: (typeof trRows)[number]): TopUpLine => ({ key: `tr:${r.key}`, scope: dailyTrScope(r, orders.tr, dayISO)!, qty: r.qty });
  const lvLine = (r: (typeof lvRows)[number]): TopUpLine => ({ key: `lv:${r.key}`, scope: dailyLvScope(r, orders.lv, dayISO)!, qty: r.qty });
  const doneLines = [
    ...(Array.isArray(input.done?.tr) ? input.done.tr : []).slice(0, DAILY_SHEET_MAX_ROWS).map((x) => ({ scope: dailyTrScope({ mo: String(x?.mo ?? "").trim(), item: String(x?.item ?? "").toUpperCase(), dept: String(x?.dept ?? "") }, orders.tr, dayISO), qty: Number(x?.qty) })),
    ...(Array.isArray(input.done?.lv) ? input.done.lv : []).slice(0, DAILY_SHEET_MAX_ROWS).map((x) => ({ scope: dailyLvScope({ mo: String(x?.mo ?? "").trim(), item: String(x?.item ?? "").toUpperCase(), step: String(x?.step ?? "") }, orders.lv, dayISO), qty: Number(x?.qty) })),
  ].filter((d): d is { scope: DayScope; qty: number } => d.scope !== null && Number.isFinite(d.qty) && d.qty > 0);
  const topUp = createTopUp([...trRows.filter((r) => !r.issue).map(trLine), ...lvRows.filter((r) => !r.issue).map(lvLine)], doneLines, (sc) => recordedOn(recorded, sc, shift), onDay);
  /** One production line: what it adds once the day's own pieces are counted, written through `write`. */
  const saveLine = async (key: string, line: TopUpLine, write: (fd: FormData) => Promise<{ ok: boolean; error?: string }>) => {
    const t = topUp.plan(line);
    if (t.add <= 0) { results.push({ key, ok: true, added: 0, note: `already on the Daily log for this day (${t.held}) — nothing added` }); return; }
    const fd = new FormData();
    fd.set("date", dayISO);
    if (shift) fd.set("shift", shift);
    fd.set("qty", String(t.add));
    if (t.holds !== null) fd.set("dayHolds", String(t.holds));
    const note = topUpNote(line.qty, t, onDay);
    if (note) fd.set("importNote", note);
    const res = await write(fd);
    if (res.ok) topUp.wrote(line, t.add);
    results.push({ key, ok: res.ok, ...(res.error ? { error: res.error } : {}), ...(res.ok ? { added: t.add, ...(note ? { note } : {}) } : {}) });
  };

  for (const r of trRows) {
    if (r.issue) { results.push({ key: r.key, ok: false, error: r.issue }); continue; }
    const o = matchDailyOrder(r.mo, orders.tr)!;
    await saveLine(r.key, trLine(r), (fd) => {
      fd.set("dept", r.dept);
      fd.set("bom", o.bom);
      fd.set("mo", o.mo);
      fd.set("item", r.item);
      fd.set("planNo", String(planNo));
      fd.set("source", "sheet");
      // the report names the MO the pieces were made on: recorded there, ahead of the BOM's fill order if so (the row says so)
      fd.set("outOfOrder", "1");
      return recordOutput(fd);
    });
  }

  for (const r of lvRows) {
    if (r.issue) { results.push({ key: r.key, ok: false, error: r.issue }); continue; }
    const o = matchDailyOrder(r.mo, orders.lv)!;
    await saveLine(r.key, lvLine(r), (fd) => {
      fd.set("stage", r.step);
      fd.set("mo", o.mo);
      fd.set("item", r.item);
      return recordLvSheetOutput(fd);
    });
  }

  let attSaved = false;
  const seen = new Set<string>();
  for (const x of att) {
    const key = String(x?.key ?? "");
    const a = { dept: String(x?.dept ?? ""), roster: nOrNull(x?.roster), present: Number(x?.present), absent: nOrNull(x?.absent), overtime: Number(x?.overtime ?? 0) };
    if (Number.isNaN(a.roster) || Number.isNaN(a.absent)) { results.push({ key, ok: false, error: "Roster and absent are whole numbers ≥ 0." }); continue; }
    const dept = isRosterDept(a.dept) ? a.dept : "";
    const issue = attendanceIssue({ ...a, dept }, rights.attendance);
    if (issue || !dept) { results.push({ key, ok: false, error: issue ?? "Pick the department." }); continue; }
    if (seen.has(dept)) { results.push({ key, ok: false, error: "This department is on the sheet twice — keep one line." }); continue; }
    seen.add(dept);
    try {
      const guard = await requirePerm(shiftPermKey(dept));
      if (guard.error) { results.push({ key, ok: false, error: guard.error }); continue; }
      const { replacedWorkers } = await prisma.$transaction((tx) => writeDeptDay(tx, { date, dept, roster: a.roster, present: a.present, absent: a.absent, overtime: a.overtime, source: "sheet", by: guard.user?.name ?? null }, hrs));
      attSaved = true;
      results.push({ key, ok: true, ...(replacedWorkers ? { note: `replaced the day's ${replacedWorkers} worker-by-worker rows` } : {}) });
    } catch (e) {
      results.push({ key, ok: false, error: userMessage(e, "save the attendance") });
    }
  }
  if (attSaved) for (const p of ["/shifts", "/tracker", "/"]) revalidatePath(p);
  // the save, kept with the file's hash: the same file picked again says who saved from it and when
  const wrote = results.filter((r) => r.ok && r.added !== 0).length;
  const importId = file && wrote > 0
    ? await noteImport({ kind: "daily-sheet", file, own, line: null, about: `the report of ${dayISO}`, lines: wrote, again: prior.length > 0 && onDay === "add", user })
    : file?.importId ?? null;
  return { ok: results.every((r) => r.ok), results, importId };
}
