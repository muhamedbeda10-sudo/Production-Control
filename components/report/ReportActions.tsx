"use client";

import Link from "next/link";
import { Eye, FileSpreadsheet, FileText } from "lucide-react";

/** A report's two exports (ADR 0107, Beda 15-12): its Excel file from the server (every page a sheet, the charts the
 *  file's own) for the filters shown, and the page printed as a PDF (its paper header, charts as on screen). */
export function ReportActions({ excelHref, previewHref, scope, pages, page }: {
  /** Left out on the Dashboard (#960): it has no Excel file, only its page printed. */
  excelHref?: string;
  /** The Excel file shown in the app before its download (#953). */
  previewHref?: string;
  /** What the filters on screen cover, in words: the day or period, the shift, the plan month, the line. */
  scope: string;
  /** Every page of the report (the Excel file's sheets) and the one on screen (the PDF). */
  pages: readonly string[]; page: string;
}) {
  return (
    <span className="no-print inline-flex items-center gap-1">
      {previewHref && <Link className="btn btn-ghost btn-sm" href={previewHref} title={`Preview the Excel file — ${scope}\nSee it sheet by sheet with the day's readiness, then download that very file`}>
        <Eye size={15} aria-hidden /> Preview
      </Link>}
      {excelHref && <a className="btn btn-ghost btn-sm" href={excelHref} download title={`Excel — ${scope}\nAll ${pages.length} pages, a sheet each: ${pages.join(", ")}; charts as Excel's own`}>
        <FileSpreadsheet size={15} className="text-ok-fg" aria-hidden /> Excel
      </a>}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.print()} title={`PDF — ${scope}\nThis page as shown: ${page} (Save as PDF in the print dialog)`}>
        <FileText size={15} className="text-bad-fg" aria-hidden /> PDF
      </button>
    </span>
  );
}
