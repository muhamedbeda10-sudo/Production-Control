"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/primitives";

/** A report's two exports (ADR 0107, Beda 15-12): its Excel file from the server (every page a sheet, the charts the
 *  file's own) for the filters shown, and the page printed as a PDF (its paper header, charts as on screen). */
export function ReportActions({ excelHref, scope, pages, page }: {
  excelHref: string;
  /** What the filters on screen cover, in words: the day or period, the shift, the plan month, the line. */
  scope: string;
  /** Every page of the report (the Excel file's sheets) and the one on screen (the PDF). */
  pages: readonly string[]; page: string;
}) {
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      <a className="hd-btn btn-lg hd-btn-main" href={excelHref} download title={`Excel: ${scope}\nAll ${pages.length} pages, a sheet each: ${pages.join(", ")}; charts as Excel's own`}>
        <Download size={16} aria-hidden /> Export Excel
      </a>
      <Button onClick={() => window.print()} title={`PDF: ${scope}\nThis page as shown: ${page} (Save as PDF in the print dialog)`}>PDF</Button>
    </div>
  );
}
