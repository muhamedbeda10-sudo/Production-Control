"use client";

import { useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";

// The report file (Beda 09-12 13:07: the report out of the app as Excel, the same form as the sheet's; on the Dashboard
// only, card 13:37). The first file after a change of the data takes a while to make (every day of the month x every
// shift), so the button says so while it waits.
export function ReportExcelButton({ day }: { day: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/report/excel?day=${encodeURIComponent(day)}`); // the day on screen, as the sheet's file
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
      <button type="button" className="btn btn-ghost btn-sm" onClick={download} disabled={busy}
        title="The report as an Excel file: every day of the month, with the day, shift and month pickers of the sheet's file">
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <FileSpreadsheet size={14} aria-hidden />}
        {busy ? "Making the file…" : "Excel"}
      </button>
      {error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </span>
  );
}
