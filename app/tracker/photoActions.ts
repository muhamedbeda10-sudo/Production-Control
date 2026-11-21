"use server";

import { getCurrentUser } from "@/lib/server/auth";
import { recordOutput } from "@/app/worklist/actions";
import { photoDeptsOf, photoOrders } from "@/lib/server/photoOutput";
import { getPlanWindows, getSettings } from "@/lib/server/data";
import { findPlanForDate } from "@/lib/domain/findPlan";
import { parseISODate, factoryDayISO } from "@/lib/domain/dates";
import { isShiftCode } from "@/lib/domain/shifts";
import { PHOTO_MAX_ROWS, photoItem, photoDept, photoRowIssue } from "@/lib/domain/photoOutput";
import type { Ahead } from "@/lib/domain/groupSpread";

// The photo's rows as the person checked them in the Plan Tracker's popup
// (components/PhotoOutputReader.tsx): each one recorded on its own through
// the Floor's own write (recordOutput) — its department's key, the hold, the
// chain, the fill order and the order's lock, exactly as a line typed there —
// on the day and shift the person picked for it. A row refused keeps its
// reason; the rows recorded before it stand.

export interface PhotoSaveRow {
  key: string;
  mo: string;
  item: string;
  dept: string;
  qty: number;
  /** The day the pieces count on, YYYY-MM-DD. */
  dayISO: string;
  /** S9 day | S11 night. */
  shift: string;
  /** The person confirmed recording ahead of the BOM's fill order. */
  outOfOrder?: boolean;
}

export interface PhotoSaveResult {
  key: string;
  ok: boolean;
  error?: string;
  outOfOrder?: Ahead[];
}

export async function savePhotoOutput(rows: PhotoSaveRow[]): Promise<{ ok: boolean; error?: string; results: PhotoSaveResult[] }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page.", results: [] };
  const depts = photoDeptsOf(user);
  if (depts.length === 0) return { ok: false, error: "You record no department.", results: [] };
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: "Nothing to save.", results: [] };
  if (rows.length > PHOTO_MAX_ROWS) return { ok: false, error: `At most ${PHOTO_MAX_ROWS} rows at once.`, results: [] };

  const [orders, windows, settings] = await Promise.all([photoOrders(), getPlanWindows(), getSettings()]);
  const todayISO = factoryDayISO(new Date());
  const results: PhotoSaveResult[] = [];
  for (const r of rows) {
    const key = String(r?.key ?? "");
    const mo = String(r?.mo ?? "").trim();
    const item = photoItem(r?.item);
    const dept = photoDept(r?.dept);
    const qty = Number(r?.qty);
    const dayISO = String(r?.dayISO ?? "");
    const shift = String(r?.shift ?? "");
    const issue = photoRowIssue({ mo, item, dept, qty }, orders, depts);
    if (issue) { results.push({ key, ok: false, error: issue }); continue; }
    const date = parseISODate(dayISO);
    if (!date) { results.push({ key, ok: false, error: "Pick the day." }); continue; }
    if (dayISO > todayISO) { results.push({ key, ok: false, error: "The day is after today — production is recorded on a day it was made." }); continue; }
    if (!isShiftCode(shift)) { results.push({ key, ok: false, error: "Pick the shift." }); continue; }
    const order = orders.find((o) => o.mo === mo)!;
    // the plan the day falls in — as a tracker cell's (ahead-of-plan work
    // falls back to the newest plan, then the setup bucket 0)
    const planNo = findPlanForDate(windows, date, settings.leadCut) ?? (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
    const fd = new FormData();
    fd.set("date", dayISO);
    fd.set("shift", shift);
    fd.set("dept", dept);
    fd.set("bom", order.bom);
    fd.set("mo", mo);
    fd.set("item", item);
    fd.set("qty", String(qty));
    fd.set("planNo", String(planNo));
    fd.set("source", "photo");
    if (r.outOfOrder) fd.set("outOfOrder", "1");
    const res = await recordOutput(fd);
    results.push({ key, ok: res.ok, ...(res.error ? { error: res.error } : {}), ...(res.outOfOrder ? { outOfOrder: res.outOfOrder } : {}) });
  }
  return { ok: results.every((x) => x.ok), results };
}
