"use client";

import { TableFrame, TableEmpty } from "@/components/DataTable";
import { columnName, type SheetPreview } from "@/lib/domain/sheetPreview";
import { formatQty } from "@/lib/domain/format";

/** One sheet of a kept file as Excel lays it out (column letters, row numbers), as the server read it
 *  (lib/domain/sheetPreview.ts): a sheet paper on the Log and a report's Excel file before its download (#953). */
export function SheetGrid({ sheet }: { sheet: SheetPreview }) {
  return (
    <>
      {sheet.rows.length === 0 ? <TableEmpty title="This sheet is empty" /> : (
        <TableFrame card density="own" className="paper-sheet">
          <table className="erp-table grid-lines border-collapse">
            <thead><tr><th><span className="sr-only">Row</span></th>{sheet.rows[0].map((_, c) => <th key={c}>{columnName(c)}</th>)}</tr></thead>
            <tbody>{sheet.rows.map((row, r) => <tr key={r}><th scope="row" className="tabnum text-muted">{r + 1}</th>{row.map((v, c) => <td key={c}>{v}</td>)}</tr>)}</tbody>
          </table>
        </TableFrame>
      )}
      {(sheet.moreRows > 0 || sheet.moreCols > 0) && (
        <p className="mt-2 text-fine text-muted">
          The first {formatQty(sheet.rows.length)} rows{sheet.moreCols > 0 ? ` and ${sheet.rows[0]?.length ?? 0} columns` : ""} are shown
          {sheet.moreRows > 0 ? ` (${formatQty(sheet.moreRows)} more rows)` : ""}{sheet.moreCols > 0 ? ` (${formatQty(sheet.moreCols)} more columns)` : ""}: Download for the whole file.
        </p>
      )}
    </>
  );
}
