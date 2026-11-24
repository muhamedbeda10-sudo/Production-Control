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
import { isRosterDept } from "@/lib/domain/shifts";
import { shiftPermKey } from "@/lib/domain/permissions";
import {
  DAILY_SHEET_MAX_ROWS, attendanceIssue, dailyLvIssue, dailyTrIssue, isDailyLvStep, isDailyTrDept, lvSaveOrder, matchDailyOrder, trSaveOrder,
  type DailyLvStep, type DailyTrDept,
} from "@/lib/domain/dailySheet";
import { writeDeptDay } from "@/lib/server/deptAttendance";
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

export interface SheetTrSave { key: string; mo: string; item: string; dept: string; qty: number }
export interface SheetLvSave { key: string; mo: string; item: string; step: string; qty: number }
export interface SheetAttSave { key: string; dept: string; roster: number | null; present: number; absent: number | null; overtime: number }
export interface SheetSaveResult { key: string; ok: boolean; error?: string; note?: string }

const nOrNull = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : NaN);

export async function saveDailySheet(input: { dayISO: string; tr: SheetTrSave[]; lv: SheetLvSave[]; attendance: SheetAttSave[] }): Promise<{ ok: boolean; error?: string; results: SheetSaveResult[] }> {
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

  const rights = dailyRightsOf(user);
  const [orders, windows, settings, hrs] = await Promise.all([dailyOrders(), getPlanWindows(), getSettings(), getShiftHours()]);
  // the plan the day falls in — as a tracker cell's (ahead-of-plan work falls
  // back to the newest plan, then the setup bucket 0)
  const planNo = findPlanForDate(windows, date, settings.leadCut) ?? (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
  const results: SheetSaveResult[] = [];

  for (const r of trSaveOrder(tr.map((x) => ({ key: String(x?.key ?? ""), mo: String(x?.mo ?? "").trim(), item: String(x?.item ?? "").toUpperCase(), dept: String(x?.dept ?? ""), qty: Number(x?.qty) })))) {
    if (!isItem(r.item) || !isDailyTrDept(r.dept)) { results.push({ key: r.key, ok: false, error: "Pick the component and the stage." }); continue; }
    const issue = dailyTrIssue({ mo: r.mo, item: r.item as Item, dept: r.dept as DailyTrDept, qty: r.qty }, orders.tr, rights.tr);
    if (issue) { results.push({ key: r.key, ok: false, error: issue }); continue; }
    const o = matchDailyOrder(r.mo, orders.tr)!;
    const fd = new FormData();
    fd.set("date", dayISO);
    fd.set("dept", r.dept);
    fd.set("bom", o.bom);
    fd.set("mo", o.mo);
    fd.set("item", r.item);
    fd.set("qty", String(r.qty));
    fd.set("planNo", String(planNo));
    fd.set("source", "sheet");
    // the report names the MO the pieces were made on: recorded there, ahead of the BOM's fill order if so (the row says so)
    fd.set("outOfOrder", "1");
    const res = await recordOutput(fd);
    results.push({ key: r.key, ok: res.ok, ...(res.error ? { error: res.error } : {}) });
  }

  for (const r of lvSaveOrder(lv.map((x) => ({ key: String(x?.key ?? ""), mo: String(x?.mo ?? "").trim(), item: String(x?.item ?? "").toUpperCase(), step: String(x?.step ?? ""), qty: Number(x?.qty) })))) {
    if (!isDailyLvStep(r.step)) { results.push({ key: r.key, ok: false, error: "Pick the stage." }); continue; }
    const issue = dailyLvIssue({ mo: r.mo, item: r.item, step: r.step as DailyLvStep, qty: r.qty }, orders.lv, rights.lv);
    if (issue) { results.push({ key: r.key, ok: false, error: issue }); continue; }
    const o = matchDailyOrder(r.mo, orders.lv)!;
    const fd = new FormData();
    fd.set("date", dayISO);
    fd.set("stage", r.step);
    fd.set("mo", o.mo);
    fd.set("item", r.item);
    fd.set("qty", String(r.qty));
    const res = await recordLvSheetOutput(fd);
    results.push({ key: r.key, ok: res.ok, ...(res.error ? { error: res.error } : {}) });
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
  return { ok: results.every((r) => r.ok), results };
}
