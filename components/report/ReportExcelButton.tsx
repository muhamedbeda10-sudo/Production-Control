"use client";

import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/primitives";

// The report file (Beda 09-12 13:07: the report out of the app as Excel, the same form as the sheet's; on the Dashboard
// only, card 13:37). The first file after a change of the data takes a while to make (every day of the month x every
// shift), so the button says so while it waits. The Management report (#511) downloads its own file with it (`path`).
const BIG_FILE = "The report as an Excel file: every day of the month, with the day, shift and month pickers of the sheet's file";
export function ReportExcelButton({ day, path = "/api/report/excel", title = BIG_FILE, label = "Excel" }: { day: string; label?: string; path?: string; title?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setBusy(true); setError("");
    try {
      const r = await fetch(`${path}?day=${encodeURIComponent(day)}`); // the day on screen, as the sheet's file
      if (!r.ok) { // the route answers in a short plain sentence; a proxy's error page is not shown as it is
        const text = /^text\/plain/.test(r.headers.get("content-type") ?? "") ? (await r.text()).slice(0, 200) : "";
        throw new Error(text || `The file could not be made (${r.status}): try again in a minute.`);
      }
      const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? "ATC_Daily_Production_Report.xlsx";
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The file could not be made.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="ghost" size="sm" icon={FileSpreadsheet} busy={busy} busyLabel="Making the file…" onClick={download}
        title={title}>
        {label}
      </Button>
      {error && <span role="alert" className="text-xs text-bad-fg">{error}</span>}
    </span>
  );
}
