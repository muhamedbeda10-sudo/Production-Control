"use client";

import { useEffect, useState, useTransition } from "react";
import { ClipboardList, Download, FileCheck2, FileSpreadsheet, Loader2, Undo2, X } from "lucide-react";
import { EmptyState, Note } from "@/components/primitives";
import { ErrorState } from "@/components/DataTable";
import { TableSkeleton } from "@/components/TableSkeleton";
import { LayoutView, SheetView, reportLine, useReportView } from "@/components/AiReportPreview";
import { FAILED, fdOf } from "@/components/AiReportsView";
import { loadFilePreview } from "@/app/ai/panel/actions";
import { undoReportChange } from "@/app/ai/reports/actions";
import type { FormPreview } from "@/lib/domain/formPreview";
import { aiFileHref, reportFormHref } from "@/lib/domain/links";

// A saved report open beside the chat, to work on it with the assistant: the
// report as it looks — a form's workbook, an Excel report's file made for its
// period, a written report's layout (components/AiReportPreview.tsx) — read
// again whenever an answer changed it (`rev`), so a change asked for in the
// chat lands in front of the person; Undo for the last change; a form's
// workbook to download. When an answer makes a file (a form filled in, the
// report run), that file (`made`, its id) opens here too, on a view of its
// own. A workbook's own colours are its own; the panel's are the app's.

type Side = "report" | "made";

export function AiReportStudio({ report, rev, made, onClose, onChanged }: {
  report: { id: number; name: string; form: string | null };
  /** Counts the answers that changed a saved report or form: the report is read again on each. */
  rev: number;
  /** The last file an answer made in this chat — the report run, a form filled in — or none. */
  made: number | null;
  onClose: () => void;
  /** The report was put back by Undo here: the Reports pane reads again. */
  onChanged: () => void;
}) {
  const [side, setSide] = useState<Side>("report");
  const [attempt, setAttempt] = useState(0);
  const { view, error, reading } = useReportView(report.id, `${rev}:${attempt}`);
  // (`id`: the file that is drawn — a later file that is no workbook is read, and leaves this one in place)
  const [copy, setCopy] = useState<{ read?: number; id?: number; preview?: FormPreview }>({});
  const [at, setAt] = useState(0);
  const [undoing, startUndo] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // a file just made: read, and brought to the front
  useEffect(() => {
    if (made === null) return;
    let live = true;
    loadFilePreview(made)
      .then((r) => {
        if (!live) return;
        // a file that is no workbook (a PDF the answer made) is not drawn: the report stays in front
        if (r.ok) { setCopy({ read: made, id: made, preview: r.preview }); setSide("made"); setAt(0); }
        else setCopy((c) => ({ ...c, read: made }));
      })
      .catch(() => { if (live) setCopy((c) => ({ ...c, read: made })); });
    return () => { live = false; };
  }, [made]);

  const undo = () => {
    setMsg(null);
    startUndo(async () => {
      const r = await undoReportChange(fdOf({ id: String(report.id) })).catch(() => FAILED);
      if (r.ok) {
        setAttempt((n) => n + 1);
        onChanged();
      } else setMsg({ ok: false, text: r.error });
    });
  };

  const busy = reading || (made !== null && copy.read !== made);
  const on: Side = side === "made" && copy.preview ? "made" : "report";
  // the report's name as it is kept now — the assistant may rename it, Undo may put an older one back
  const name = view?.name ?? report.name;
  const title = on === "made" ? copy.preview!.name : report.form ?? name;
  const sub = on === "made" ? `Just made — ${name}` : report.form ? name : view ? reportLine(view) : "";
  const download = on === "made" && copy.id ? aiFileHref(copy.id) : report.form ? reportFormHref(report.id) : null;
  const pick = (s: Side) => { setSide(s); setAt(0); };

  return (
    <section className="form-studio" aria-label={`The report ${name}`}>
      <div className="ai-pane-head">
        {report.form ? <ClipboardList size={16} className="text-brand-ink shrink-0" aria-hidden /> : <FileSpreadsheet size={16} className="text-brand-ink shrink-0" aria-hidden />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold truncate" dir="auto">{title}</p>
          {sub && <p className="text-[11px] text-muted truncate" dir="auto">{sub}</p>}
        </div>
        {busy && <Loader2 size={15} className="animate-spin text-muted shrink-0" role="status" aria-label="Reading the report" />}
        {copy.preview && (
          <div className="seg shrink-0" role="group" aria-label="What is shown">
            <button type="button" className={`seg-icon ${on === "report" ? "on" : ""}`} aria-pressed={on === "report"} onClick={() => pick("report")} title="The report" aria-label="The report"><ClipboardList size={14} aria-hidden /></button>
            <button type="button" className={`seg-icon ${on === "made" ? "on" : ""}`} aria-pressed={on === "made"} onClick={() => pick("made")} title="The file just made" aria-label="The file just made"><FileCheck2 size={14} aria-hidden /></button>
          </div>
        )}
        {view?.mine && view.undoable > 0 && on === "report" && (
          <button type="button" className="btn btn-sm btn-secondary shrink-0" onClick={undo} disabled={undoing} title={view.last ? `Undo: ${view.last}` : "Undo the last change"}>
            <Undo2 size={14} aria-hidden /> {undoing ? "Undoing…" : "Undo"}
          </button>
        )}
        {download && <a className="icon-btn icon-btn-md shrink-0" href={download} download={title} title="Download" aria-label={`Download ${title}`}><Download size={16} aria-hidden /></a>}
        <button type="button" className="icon-btn icon-btn-md shrink-0" onClick={onClose} title="Close the report" aria-label="Close the report"><X size={16} aria-hidden /></button>
      </div>

      <div className="form-studio-body">
        <Note msg={msg} />
        {/* the report could not be read again: what is drawn is from before */}
        {error && view && <Note msg={{ ok: false, text: error }} />}
        {on === "made" && copy.preview ? (
          <SheetView preview={copy.preview} label={title} at={at} onAt={setAt} className="form-studio-sheet" />
        ) : !view ? (
          error ? <ErrorState title="The report could not be shown" detail={error} onRetry={() => setAttempt((n) => n + 1)} /> : <TableSkeleton rows={8} cols={6} />
        ) : (
          <>
            {view.preview && <SheetView preview={view.preview} label={title} at={at} onAt={setAt} className="form-studio-sheet" />}
            {view.note && <Note msg={{ ok: false, text: view.note }} />}
            <LayoutView view={view} />
            {!view.preview && !view.layout && !view.note && <EmptyState compact icon={FileSpreadsheet} title="Nothing to show yet" hint="Ask the assistant to run the report: the file it makes opens here." />}
          </>
        )}
      </div>
    </section>
  );
}
