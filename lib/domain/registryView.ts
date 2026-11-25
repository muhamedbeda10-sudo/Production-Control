// The Orders Registry as its screen reads it — an order's row and the
// screen's filters — shared with the assistant's sheet of the same registry.

export interface OrderRow {
  id: number;
  mo: string;
  soi: string | null;
  urgent: boolean;
  customer: string | null;
  fgCode: string | null;
  bom: string;
  kva: string | null;
  rating: string | null;
  planQty: number;
  colorRal: string | null;
  remarks: string | null;
  source: string | null;
  createdAt: string; // ISO
  /** When the row was last written (ISO) — the edit form posts it back, so a
   *  save from a row someone else changed meanwhile is refused, not written. */
  updatedAt: string;
  /** The LV panels' own columns — empty on a transformer. */
  product: string | null;
  secItem: string | null;
  ospEncloser: number;
  materialsRemarks: string | null;
  /** The plan's week of the month (the sheet's WEEK column) — read from the sheet, not typed here. */
  planWeek?: string | null;
}

/** An order as the database keeps it — the registry's columns, its times as dates. */
export type RegistryOrder = Omit<OrderRow, "createdAt" | "updatedAt"> & { createdAt: Date; updatedAt: Date };

export function orderRowOf(o: RegistryOrder): OrderRow {
  return {
    id: o.id, mo: o.mo, soi: o.soi, urgent: o.urgent, customer: o.customer, fgCode: o.fgCode, bom: o.bom, kva: o.kva, rating: o.rating,
    planQty: o.planQty, colorRal: o.colorRal, remarks: o.remarks, source: o.source,
    createdAt: o.createdAt.toISOString(), updatedAt: o.updatedAt.toISOString(),
    product: o.product, secItem: o.secItem, ospEncloser: o.ospEncloser, materialsRemarks: o.materialsRemarks,
    planWeek: o.planWeek ?? null,
  };
}

/** An order as the tracker's "Edit order" form reads it: the registry's row,
 *  its line and the tracker's spec columns. */
export interface OrderEditRow extends OrderRow {
  line: string;
  fins: string | null;
  crcSize: string | null;
  sfm: string | null;
}

export function orderEditRowOf(o: RegistryOrder & { line: string; fins: string | null; crcSize: string | null; sfm: string | null }): OrderEditRow {
  return { ...orderRowOf(o), line: o.line, fins: o.fins, crcSize: o.crcSize, sfm: o.sfm };
}

export interface RegistryFilters {
  /** Matched against the MO, BOM, SOI, FG code, KVA, product and SEC item. */
  q?: string;
  urgent?: string; // "yes" | "no"
  source?: string;
}

/** The orders the registry shows under its filters. */
export function filterOrderRows<T extends OrderRow>(rows: readonly T[], f: RegistryFilters): T[] {
  const needle = (f.q ?? "").trim().toUpperCase();
  return rows.filter((r) => {
    if (needle && !(`${r.mo} ${r.bom} ${r.soi ?? ""} ${r.fgCode ?? ""} ${r.kva ?? ""} ${r.product ?? ""} ${r.secItem ?? ""}`.toUpperCase().includes(needle))) return false;
    if (f.urgent === "yes" && !r.urgent) return false;
    if (f.urgent === "no" && r.urgent) return false;
    return !f.source || r.source === f.source;
  });
}

// ---- the weekly plan, as the registry's Weekly view lists it ----

/** One line of an imported weekly plan: an order's component with what each of the week's six days asks of it. */
export interface WeeklyRegistryRow {
  key: string;
  mo: string;
  bom: string;
  soi: string | null;
  description: string | null;
  item: string;
  required: number;
  target: number;
  remark: string | null;
  /** Pieces promised on each of the week's days (the first oven day first); 0 where none. */
  days: number[];
}

export const WEEK_DAYS = 6;

/** The plan's lines in the sheet's order, each with its days from the plan's first day (`startISO`). A promise
 *  dated outside the week's six days is left out of the days (the target still counts it). */
export function weeklyRegistryRows(
  orders: readonly { mo: string; bom: string; soi: string | null; description: string | null; item: string; requiredQty: number; targetQty: number; remark: string | null }[],
  schedules: readonly { mo: string; item: string; ovenDateISO: string; qty: number }[],
  startISO: string,
): WeeklyRegistryRow[] {
  const start = Date.parse(`${startISO}T00:00:00Z`);
  const days = new Map<string, number[]>();
  for (const s of schedules) {
    const d = Math.round((Date.parse(`${s.ovenDateISO}T00:00:00Z`) - start) / 86_400_000);
    if (!(d >= 0 && d < WEEK_DAYS)) continue;
    const k = `${s.mo}|${s.item}`;
    const row = days.get(k) ?? Array.from({ length: WEEK_DAYS }, () => 0);
    row[d] += s.qty;
    days.set(k, row);
  }
  return orders.map((o) => ({
    key: `${o.mo}|${o.item}`,
    mo: o.mo, bom: o.bom, soi: o.soi, description: o.description, item: o.item,
    required: o.requiredQty, target: o.targetQty, remark: o.remark,
    days: days.get(`${o.mo}|${o.item}`) ?? Array.from({ length: WEEK_DAYS }, () => 0),
  }));
}
