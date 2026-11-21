"use server";

import { getCurrentUser } from "@/lib/server/auth";
import { recordGroupOutput, recordOutput } from "@/app/worklist/actions";
import { recordLvPhotoOutput } from "@/app/lv/actions";
import { photoDeptsOf, photoOrders } from "@/lib/server/photoOutput";
import { getPlanWindows, getSettings } from "@/lib/server/data";
import { findPlanForDate } from "@/lib/domain/findPlan";
import { parseISODate, factoryDayISO } from "@/lib/domain/dates";
import { PHOTO_MAX_ROWS, photoDept, photoItem, photoRowIssue, resolvePhotoTarget, type PhotoLine } from "@/lib/domain/photoOutput";
import type { Ahead } from "@/lib/domain/groupSpread";

// The photo's rows as the person checked them in the Plan Tracker's popup
// (components/PhotoOutputReader.tsx), each recorded on its own, on the day
// the person picked for it, behind its department's (stage's) own key:
//   - a row naming an MO goes on that order — on the transformers through
//     the Floor's write (recordOutput: the hold, the chain, the lock, and the
//     fill order asked about first);
//   - a row naming a BOM is spread over the BOM's open orders exactly as the
//     tracker's merged row spreads them — on the transformers the weekly
//     plans' MOs first, the oldest week first, in the fill order
//     (recordGroupOutput, `source` "photo"); on the panels down the plan
//     sheet (recordLvPhotoOutput).
// A row refused keeps its reason; the rows recorded before it stand.

export interface PhotoSaveRow {
  key: string;
  /** The MO or the BOM, as read or typed. */
  target: string;
  item: string;
  dept: string;
  qty: number;
  /** The day the pieces count on, YYYY-MM-DD. */
  dayISO: string;
  /** The person confirmed recording ahead of the BOM's fill order. */
  outOfOrder?: boolean;
}

export interface PhotoSaveResult {
  key: string;
  ok: boolean;
  error?: string;
  outOfOrder?: Ahead[];
}

export async function savePhotoOutput(rows: PhotoSaveRow[], lineIn: PhotoLine = "TR"): Promise<{ ok: boolean; error?: string; results: PhotoSaveResult[] }> {
  const line: PhotoLine = lineIn === "LV" ? "LV" : "TR";
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page.", results: [] };
  const depts = photoDeptsOf(user, line);
  if (depts.length === 0) return { ok: false, error: `You record no ${line === "LV" ? "LV stage" : "department"}.`, results: [] };
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: "Nothing to save.", results: [] };
  if (rows.length > PHOTO_MAX_ROWS) return { ok: false, error: `At most ${PHOTO_MAX_ROWS} rows at once.`, results: [] };

  const [orders, windows, settings] = await Promise.all([photoOrders(line), getPlanWindows(), getSettings()]);
  const todayISO = factoryDayISO(new Date());
  const results: PhotoSaveResult[] = [];
  for (const r of rows) {
    const key = String(r?.key ?? "");
    const target = String(r?.target ?? "").trim();
    const item = line === "LV" ? "" : photoItem(r?.item);
    const dept = photoDept(r?.dept, line);
    const qty = Number(r?.qty);
    const dayISO = String(r?.dayISO ?? "");
    const issue = photoRowIssue({ target, item, dept, qty }, orders, depts, line);
    if (issue) { results.push({ key, ok: false, error: issue }); continue; }
    const date = parseISODate(dayISO);
    if (!date) { results.push({ key, ok: false, error: "Pick the day." }); continue; }
    if (dayISO > todayISO) { results.push({ key, ok: false, error: "The day is after today — production is recorded on a day it was made." }); continue; }
    const t = resolvePhotoTarget(target, orders)!;
    const fd = new FormData();
    fd.set("date", dayISO);
    fd.set("bom", t.bom);
    fd.set("qty", String(qty));
    fd.set("source", "photo");
    let res: { ok: boolean; error?: string; outOfOrder?: Ahead[] };
    if (line === "LV") {
      fd.set("stage", dept);
      fd.set("mos", t.mos.join(","));
      res = await recordLvPhotoOutput(fd);
    } else {
      fd.set("dept", dept);
      fd.set("item", item);
      if (t.kind === "mo") {
        // the plan the day falls in — as a tracker cell's (ahead-of-plan work
        // falls back to the newest plan, then the setup bucket 0)
        const planNo = findPlanForDate(windows, date, settings.leadCut) ?? (windows.length ? Math.max(...windows.map((w) => w.planNo)) : 0);
        fd.set("mo", t.code);
        fd.set("planNo", String(planNo));
        if (r.outOfOrder) fd.set("outOfOrder", "1");
        res = await recordOutput(fd);
      } else {
        fd.set("mos", t.mos.join(","));
        res = await recordGroupOutput(fd);
      }
    }
    results.push({ key, ok: res.ok, ...(res.error ? { error: res.error } : {}), ...(res.outOfOrder ? { outOfOrder: res.outOfOrder } : {}) });
  }
  return { ok: results.every((x) => x.ok), results };
}
