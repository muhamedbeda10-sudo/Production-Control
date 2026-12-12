"use client";

import { orderHref } from "@/lib/domain/links";
import { useMemo } from "react";
import Link from "next/link";
import { SearchBox, SelectFilter, FilterBar, useSavedFilter } from "@/components/FilterControls";
import { SheetButton, useSheet, EmptyRow, TableEmpty, TableFrame } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { LINE_LABEL, isBoxLine, type ProductLine } from "@/lib/domain/lines";
import { filterOrderRows, type OrderRow } from "@/lib/domain/registryView";
import { Badge, IconTag } from "@/components/Badge";

export type { OrderRow };

// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
const COLS: SheetCols<OrderRow> = {
  mo: (r) => r.mo,
  bom: (r) => r.bom,
  soi: (r) => r.soi,
  customer: (r) => r.customer,
  urgent: (r) => r.urgent,
  fgCode: (r) => r.fgCode,
  product: (r) => r.product,
  secItem: (r) => r.secItem,
  planQty: (r) => r.planQty,
  ospEncloser: (r) => (r.ospEncloser > 0 ? r.ospEncloser : null),
  remarks: (r) => r.remarks,
  materialsRemarks: (r) => r.materialsRemarks,
  kva: (r) => r.kva,
  rating: (r) => r.rating,
  colorRal: (r) => r.colorRal,
  week: (r) => r.planWeek ?? null,
  source: (r) => r.source,
};

/** The registry of ONE product line: the sheet's plans' orders (the Plan Tracker's), read only — the orders are changed
 *  on their plans, not here. A transformer reads by its KVA, rating and colour; an LV panel by its type (LSS / USS) and
 *  its SEC item — so the middle of the table is the line's, and the rest is shared. `source` is the plan month. */
export function OrdersTable({ rows, line = "TR", lineSwitch, actions }: {
  rows: OrderRow[];
  line?: ProductLine;
  /** The page's Transformers | LV Panels switch, first in the filter bar. */
  lineSwitch?: React.ReactNode;
  /** The page's own buttons (Plan changes), at the bar's end: one bar in the top bar, never two (docs/navigation.md). */
  actions?: React.ReactNode;
}) {
  const lv = isBoxLine(line);
  // filters survive navigating away and back (sessionStorage per tab)
  const [q, setQ] = useSavedFilter("orders.q");
  const [source, setSource] = useSavedFilter("orders.source");

  const months = useMemo(() => [...new Set(rows.map((r) => r.source ?? ""))].filter(Boolean).sort(), [rows]);

  const filtered = useMemo(() => filterOrderRows(rows, { q, source }), [rows, q, source]);
  const sheet = useSheet(filtered, COLS);

  const hasActive = !!(q || source);
  const resetFilters = () => { setQ(""); setSource(""); };
  const totalQty = sheet.rows.reduce((s, r) => s + r.planQty, 0);

  return (
    <>
      <FilterBar count={sheet.rows.length} total={rows.length} onReset={resetFilters} hasActive={hasActive} head={lineSwitch} actions={actions}>
        <SearchBox value={q} onChange={setQ} placeholder="Search MO / BOM / SOI / FG…" settle />
        {months.length > 1 && (
          <SelectFilter label="Month" value={source} onChange={setSource} options={months.map((s) => ({ value: s, label: s }))} />
        )}
        <span className="text-xs text-muted">Total qty (shown): <b className="text-foreground tabnum">{totalQty}</b></span>
      </FilterBar>

      <TableFrame card sheet={sheet}>
        <table className="table-cards w-full text-sm border-collapse">
          <thead>
            <tr className="bg-brand-fill text-white text-left">
              <th className="p-2">MO<SheetButton col="mo" name="MO" /></th>
              <th className="p-2">BOM<SheetButton col="bom" name="BOM" /></th>
              <th className="p-2">SOI<SheetButton col="soi" name="SOI" /></th>
              <th className="p-2">Customer<SheetButton col="customer" name="Customer" /></th>
              <th className="p-2 text-center">Urgent<SheetButton col="urgent" name="Urgent" /></th>
              <th className="p-2">FG Code<SheetButton col="fgCode" name="FG Code" /></th>
              {lv ? (
                <>
                  <th className="p-2 text-center" title="The panel type on the plan: LSS or USS">Product<SheetButton col="product" name="Product" /></th>
                  <th className="p-2">SEC Item<SheetButton col="secItem" name="SEC Item" /></th>
                  <th className="p-2 text-center">Planned Qty<SheetButton col="planQty" name="Planned Qty" /></th>
                  <th className="p-2 text-center" title="Enclosures bought outside rather than made here">OSP Encl.<SheetButton col="ospEncloser" name="OSP Enclosures" /></th>
                  <th className="p-2">Remarks<SheetButton col="remarks" name="Remarks" /></th>
                  <th className="p-2">Materials<SheetButton col="materialsRemarks" name="Materials" /></th>
                </>
              ) : (
                <>
                  <th className="p-2 text-center">KVA<SheetButton col="kva" name="KVA" /></th>
                  <th className="p-2">Rating<SheetButton col="rating" name="Rating" /></th>
                  <th className="p-2 text-center">Plan Qty<SheetButton col="planQty" name="Plan Qty" /></th>
                  <th className="p-2">RAL<SheetButton col="colorRal" name="RAL" /></th>
                </>
              )}
              <th className="p-2 text-center" title="The week of its month the plan puts the order in — the monthly sheet's WEEK column, set by the import">Week<SheetButton col="week" name="Week" /></th>
              <th className="p-2 text-center">Month<SheetButton col="source" name="Month" /></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <EmptyRow span={lv ? 14 : 12}>
                {rows.length === 0
                  ? <TableEmpty title={`No ${LINE_LABEL[line]} orders yet`} hint="The plans hold no order of this line." />
                  : <TableEmpty filtered title="No row matches the filters" onClear={hasActive ? resetFilters : undefined} />}
              </EmptyRow>
            )}
            {sheet.rows.map((r) => (
              <tr key={r.id}>
                <td className="p-2 font-bold whitespace-nowrap text-xs">{r.mo}</td>
                <td className="p-2 font-bold whitespace-nowrap">
                  <Link href={orderHref({ bom: r.bom, line })} className="text-brand-ink hover:underline">{r.bom}</Link>
                </td>
                <td className="p-2 text-xs whitespace-nowrap">{r.soi ?? "—"}</td>
                <td className="p-2 text-xs whitespace-nowrap">{r.customer ?? <span className="text-muted">—</span>}</td>
                <td className="p-2 text-center">{r.urgent && <IconTag kind="urgent" />}</td>
                <td className="p-2 text-xs whitespace-nowrap text-muted">{r.fgCode ?? "—"}</td>
                {lv ? (
                  <>
                    <td className="p-2 text-center"><Badge>{r.product ?? "—"}</Badge></td>
                    <td className="p-2 text-xs whitespace-nowrap tabnum text-muted">{r.secItem ?? "—"}</td>
                    <td className="p-2 text-center font-extrabold tabnum">{r.planQty}</td>
                    <td className="p-2 text-center tabnum">{r.ospEncloser > 0 ? r.ospEncloser : <span className="text-muted">—</span>}</td>
                    <td className="p-2 text-xs max-w-[12rem]">{r.remarks ?? <span className="text-muted">—</span>}</td>
                    <td className="p-2 text-xs max-w-[16rem]">{r.materialsRemarks ?? <span className="text-muted">—</span>}</td>
                  </>
                ) : (
                  <>
                    <td className="p-2 text-center tabnum">{r.kva ?? "—"}</td>
                    <td className="p-2 text-xs whitespace-nowrap text-muted">{r.rating ?? "—"}</td>
                    <td className="p-2 text-center font-extrabold tabnum">{r.planQty}</td>
                    <td className="p-2 text-xs whitespace-nowrap">{r.colorRal ?? "—"}</td>
                  </>
                )}
                <td className="p-2 text-xs text-center whitespace-nowrap">{r.planWeek ?? <span className="text-muted">—</span>}</td>
                <td className="p-2 text-xs text-center whitespace-nowrap">{r.source ?? <span className="text-muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
    </>
  );
}
