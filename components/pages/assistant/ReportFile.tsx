"use client";

import { Sheet } from "lucide-react";
import { fetchMade } from "@/components/downloadXlsx";
import { XLSX_TYPE } from "@/lib/domain/aiFiles";
import { TakeFile } from "./TakeFile";

/** An Excel file under an answer, with the buttons that take it. */
export default function ReportFile({ href, title, note }: { href: string; title: string; note: string }) {
  return (
    <div className="new-handed-file">
      <Sheet aria-hidden />
      <span><b dir="auto">{title}</b><small>{note ? `${note}, Excel` : "Excel"}</small></span>
      <TakeFile get={() => fetchMade(href)} sample={["report.xlsx", XLSX_TYPE]} what={title} />
    </div>
  );
}
