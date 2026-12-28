"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Eye, Sheet } from "lucide-react";
import { IconButton } from "hadi-ui";
import { fetchMade } from "@/components/downloadXlsx";
import { XLSX_TYPE } from "@/lib/domain/aiFiles";
import type { SheetSeen } from "@/lib/domain/assistant/answer";
import { TakeFile, type Taken } from "./TakeFile";

const BookView = dynamic(() => import("./BookView"), { ssr: false });

const KEPT_MS = 60_000;
/** An Excel file under an answer, with the icons that open it here and take it. */
export default function ReportFile({ href, title, note, sheets }: { href: string; title: string; note: string; /** A made file: its sheets, whose charts are drawn in the opened file too. */ sheets?: readonly SheetSeen[] }) {
  const [open, setOpen] = useState(false), made = useRef<Promise<Taken | string> | null>(null);
  // the server makes a report's file once for looking at it, downloading it and sending it
  const get = () => {
    const now = made.current ?? fetchMade(href);
    made.current = now;
    const drop = () => { if (made.current === now) made.current = null; };
    // a report moves with the records, so its file is kept for one look and what follows it
    void now.then((x) => { if (typeof x === "string") drop(); else setTimeout(drop, KEPT_MS); }, drop);
    return now;
  };
  return (
    <div className="new-handed-file">
      <Sheet aria-hidden />
      <span><b dir="auto">{title}</b><small>{note ? `${note}, Excel` : "Excel"}</small></span>
      <span className="new-actions">
        <IconButton label="Open" aria-label={`Open ${title}`} icon={<Eye size={16} aria-hidden />} onClick={() => setOpen(true)} />
        <TakeFile get={get} sample={["report.xlsx", XLSX_TYPE]} what={title} moves />
      </span>
      {open && <BookView title={title} get={get} drawn={sheets} onClose={() => setOpen(false)} />}
    </div>
  );
}
