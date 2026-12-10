import "server-only";
import * as XLSX from "xlsx";
import type { User } from "@prisma/client";
import { hasPerm } from "@/lib/server/auth";
import { WorkbookRefused, readWorkbook } from "@/lib/server/workbook";
import { loadMasterOrdersOf } from "@/lib/server/loads";
import { photoDeptsOf, photoOrders } from "@/lib/server/photoOutput";
import { isOnHold } from "@/lib/domain/hold";
import { DELIVERED_STAGE } from "@/lib/domain/constants";
import { ROSTER_DEPTS } from "@/lib/domain/shifts";
import { lvPermKey } from "@/lib/domain/lv";
import { MB_PART_ITEM, mbKindOf, partsOf } from "@/lib/domain/meterBox";
import { shiftPermKey, trackerPermKey } from "@/lib/domain/permissions";
import { DAILY_LV_STEPS, type DailyLvOrder, type SheetCell, type SheetGrid } from "@/lib/domain/dailySheet";
import type { PhotoOrder } from "@/lib/domain/photoOutput";

// What the daily report is read against (lib/domain/dailySheet.ts): the
// workbook's cells, the open orders of both lines, and what this person
// records — each department, stage and shift log behind its own key.

/** The workbook's sheets as grids, every merged range filled with its value
 *  (a component's heading spans its stage columns). Null when it is no workbook; a file that opens
 *  to far more than a report throws WorkbookRefused (lib/server/workbook.ts). */
export async function readDailyWorkbook(buffer: ArrayBuffer): Promise<SheetGrid[] | null> {
  let wb: XLSX.WorkBook;
  try {
    wb = await readWorkbook(buffer, { cellDates: true });
  } catch (e) {
    if (e instanceof WorkbookRefused) throw e;
    return null;
  }
  if (wb.SheetNames.length === 0) return null;
  return wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const opts: XLSX.Sheet2JSONOpts = { header: 1, raw: true, defval: null, blankrows: true };
    if (ws["!ref"]) {
      const range = XLSX.utils.decode_range(ws["!ref"]);
      range.s.r = 0;
      range.s.c = 0;
      opts.range = XLSX.utils.encode_range(range);
    }
    const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, opts);
    const cells: SheetCell[][] = raw.map((row) => row.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : null)));
    for (const m of ws["!merges"] ?? []) {
      const v = cells[m.s.r]?.[m.s.c] ?? null;
      for (let r = m.s.r; r <= m.e.r; r++) {
        cells[r] ??= [];
        for (let c = m.s.c; c <= m.e.c; c++) if (cells[r][c] === null || cells[r][c] === undefined) cells[r][c] = v;
      }
    }
    return { name, cells: cells.map((r) => Array.from(r, (v) => v ?? null)) };
  });
}

/** The LV line's open orders, in its fill order, with the parts each is made of. */
export async function dailyLvOrders(): Promise<DailyLvOrder[]> {
  const orders = await loadMasterOrdersOf("LV");
  return orders
    .filter((o) => o.status === "open")
    .map((o) => {
      const kind = mbKindOf(o);
      return { mo: o.mo, bom: o.bom, kva: o.kva, required: o.planQty, onHold: isOnHold(o), parts: kind ? partsOf(kind).map((p) => MB_PART_ITEM[p]) : [] };
    });
}

/** What this person records off the report: the transformer stages (Delivered
 *  included), the LV steps, and the shift logs of the departments. */
export interface DailyRights {
  tr: string[];
  lv: string[];
  attendance: string[];
}
export function dailyRightsOf(user: User | null): DailyRights {
  if (!user) return { tr: [], lv: [], attendance: [] };
  return {
    tr: [...photoDeptsOf(user, "TR"), ...(hasPerm(user, trackerPermKey(DELIVERED_STAGE)) ? [DELIVERED_STAGE] : [])],
    lv: DAILY_LV_STEPS.filter((s) => hasPerm(user, lvPermKey(s))),
    attendance: ROSTER_DEPTS.filter((d) => hasPerm(user, shiftPermKey(d))),
  };
}
export const recordsAnything = (r: DailyRights) => r.tr.length + r.lv.length + r.attendance.length > 0;

/** Both lines' open orders, the way the report is matched against them. */
export async function dailyOrders(): Promise<{ tr: PhotoOrder[]; lv: DailyLvOrder[] }> {
  const [tr, lv] = await Promise.all([photoOrders("TR"), dailyLvOrders()]);
  return { tr, lv };
}
