"use client";

import { FileSpreadsheet, FileText } from "lucide-react";

/** A report's two exports (ADR 0107, Beda 15-12): its Excel file from the server (every page a sheet, the charts the
 *  file's own) for the filters shown, and the page printed as a PDF (its paper header, charts as on screen). */
export function ReportActions({ excelHref }: { excelHref: string }) {
  return (
    <span className="no-print inline-flex items-center gap-1">
      <a className="btn btn-ghost btn-sm" href={excelHref} download title="Excel — every page of the report for the filters shown, its charts as Excel's own">
        <FileSpreadsheet size={15} className="text-ok-fg" aria-hidden /> Excel
      </a>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.print()} title="PDF — this page as shown (Save as PDF in the print dialog)">
        <FileText size={15} className="text-bad-fg" aria-hidden /> PDF
      </button>
    </span>
  );
}
