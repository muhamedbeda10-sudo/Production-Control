"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { ChevronDown, ClipboardList, Download, FileSpreadsheet, Trash2, Wand2 } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { EmptyState, Note, Tabs } from "@/components/primitives";
import { ErrorState } from "@/components/DataTable";
import { TableSkeleton } from "@/components/TableSkeleton";
import { AiMarkdown } from "@/components/AiMarkdown";
import { loadReportView } from "@/app/ai/panel/actions";
import type { ReportView } from "@/lib/server/ai/reportView";
import { REPORT_KIND_LABEL } from "@/lib/domain/aiReports";
import { FORM_PREVIEW_LIMITS, previewRows, type FormPreview, type PreviewBorder, type PreviewSheet, type PreviewStyle } from "@/lib/domain/formPreview";
import { reportFormHref } from "@/lib/domain/links";

// A saved report as it looks: a FORM drawn as its workbook is kept, an Excel
// report's file drawn as it is made for its period (with real data), a
// written report's layout written out — each sheet cell by cell on white
// paper, its fills, fonts, frames, merged blocks and pictures
// (lib/domain/formPreview.ts) — so the person sees the report before running
// it, downloads a form blank, deletes the report, or opens it beside the
// chat to change it with the assistant (components/AiReportStudio.tsx, which
// draws with SheetView and LayoutView too). Read when it opens
// (loadReportView); nothing is kept in the page.
//
// The colours, widths and heights here are the WORKBOOK's own — data, not
// the app's tokens — so they go on the cells as inline styles; everything
// the app chooses (the paper, the grid, the cell's padding) is .form-sheet's.

const edge = (b: PreviewBorder | null) => (b ? `${b.w}px ${b.line} ${b.ink}` : "1px solid transparent");

function cssOf(s: PreviewStyle): CSSProperties {
  const css: CSSProperties = {};
  if (s.fill) css.backgroundColor = s.fill;
  if (s.ink) css.color = s.ink;
  if (s.bold) css.fontWeight = 700;
  if (s.italic) css.fontStyle = "italic";
  if (s.underline) css.textDecoration = "underline";
  if (s.size) css.fontSize = `${s.size}pt`;
  if (s.align) css.textAlign = s.align;
  if (s.valign) css.alignContent = s.valign === "top" ? "start" : s.valign === "middle" ? "center" : "end";
  if (s.wrap) css.whiteSpace = "pre-wrap";
  if (s.end !== undefined) css.borderInlineEnd = edge(s.end);
  if (s.bottom !== undefined) css.borderBottom = edge(s.bottom);
  if (s.top !== undefined) css.borderTop = edge(s.top);
  if (s.start !== undefined) css.borderInlineStart = edge(s.start);
  return css;
}

/** One sheet: a grid of its columns and rows, each cell in its place — not a
 *  <table>, whose cells the app's own table rules would centre and rule. */
export function FormSheet({ sheet }: { sheet: PreviewSheet }) {
  // worked out once for a sheet: the popup is drawn again whenever its card changes
  const rows = useMemo(() => previewRows(sheet), [sheet]);
  const css = useMemo(() => sheet.styles.map(cssOf), [sheet]);
  const grid = useMemo<CSSProperties>(() => ({
    gridTemplateColumns: sheet.widths.map((w) => `${w}px`).join(" "),
    gridTemplateRows: sheet.heights.map((h) => `minmax(${h}px, auto)`).join(" "),
  }), [sheet]);
  return (
    <div className="form-sheet-wrap" dir={sheet.rtl ? "rtl" : "ltr"}>
      <div className="form-sheet" style={grid}>
        {rows.map((row, r) => row.map(({ col, cell }) => (
          <div
            key={`${r}-${col}`}
            className={`form-cell ${r === 0 ? "form-cell-top" : ""} ${col === 0 ? "form-cell-start" : ""}`}
            style={{ gridRow: `${r + 1} / span ${cell?.rowSpan ?? 1}`, gridColumn: `${col + 1} / span ${cell?.colSpan ?? 1}`, ...(cell?.style === undefined ? null : css[cell.style]) }}
          >
            {cell?.text ? <bdi>{cell.text}</bdi> : null}
          </div>
        )))}
      </div>
      {sheet.images.map((p, i) => (
        // a workbook's own picture, read as a data: address — nothing for the image optimiser to fetch
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} src={p.src} alt="" className="form-sheet-img" style={{ insetInlineStart: p.x, top: p.y, width: p.width, height: p.height }} />
      ))}
    </div>
  );
}

/** What the drawing leaves out, said in one line under it. */
export function leftOut(p: FormPreview, sheet: PreviewSheet): string {
  return [
    sheet.cut ? `The first ${FORM_PREVIEW_LIMITS.rows} rows and ${FORM_PREVIEW_LIMITS.columns} columns are shown.` : "",
    p.moreSheets > 0 ? `${p.moreSheets} more sheet${p.moreSheets === 1 ? "" : "s"} not shown.` : "",
    p.lost.length > 0 ? `Not drawn: its ${p.lost.join(", ")}.` : "",
  ].filter(Boolean).join(" ");
}

/** A drawn workbook: its sheets on tabs, the open one drawn, and what the drawing leaves out. */
export function SheetView({ preview, label, at, onAt, className = "" }: { preview: FormPreview; label: string; at: number; onAt: (n: number) => void; className?: string }) {
  const index = Math.min(at, preview.sheets.length - 1);
  const sheet = preview.sheets[index];
  if (!sheet) return null;
  const note = leftOut(preview, sheet);
  return (
    <>
      {preview.sheets.length > 1 && (
        <Tabs label="Sheets" value={String(index)} onChange={(id) => onAt(Number(id))} items={preview.sheets.map((s, i) => ({ id: String(i), label: s.name }))} />
      )}
      <div className={`form-preview ${className}`} tabIndex={0} role="group" aria-label={`${label}, sheet ${sheet.name}`}>
        <FormSheet sheet={sheet} />
      </div>
      {note && <p className="text-xs text-muted">{note}</p>}
    </>
  );
}

/** What a report says of itself beside the drawing: a written report's
 *  layout written out (its shape: headings, tables, columns), or a form's
 *  filling map, folded. */
export function LayoutView({ view }: { view: Pick<ReportView, "kind" | "layout"> }) {
  const [open, setOpen] = useState(false);
  if (!view.layout) return null;
  if (view.kind === "form") {
    return (
      <div className="form-studio-map">
        <button type="button" className="form-studio-map-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          <span className="filter-label">How it is filled</span>
        </button>
        {open && <p className="text-sm whitespace-pre-wrap break-words" dir="auto">{view.layout}</p>}
      </div>
    );
  }
  return (
    <section className="report-layout" aria-label="How the report is written">
      <p className="filter-label">How it is written</p>
      <AiMarkdown text={view.layout} />
    </section>
  );
}

/** The report's sheets and period in one line, under its name. */
export function reportLine(view: Pick<ReportView, "kind" | "sheets" | "period">): string {
  return [REPORT_KIND_LABEL[view.kind], view.period, view.kind !== "form" && view.sheets.length > 0 ? view.sheets.join(" · ") : null].filter(Boolean).join(" — ");
}

/** A saved report, read once for the popup or again for the panel. */
export function useReportView(id: number, key: string): { view: ReportView | null; error: string | null; reading: boolean } {
  const [got, setGot] = useState<{ key?: string; view?: ReportView; error?: string }>({});
  useEffect(() => {
    let live = true;
    loadReportView(id)
      .then((r) => { if (live) setGot((g) => (r.ok ? { key, view: r.view } : { ...g, key, error: r.error })); })
      .catch(() => { if (live) setGot((g) => ({ ...g, key, error: "The request failed — try again." })); });
    return () => { live = false; };
  }, [id, key]);
  return { view: got.view ?? null, error: got.key === key ? got.error ?? null : null, reading: got.key !== key };
}

/** A saved report as it looks, in a popup: its form or its Excel file drawn,
 *  its layout written out — Download for a form's workbook, Change with AI
 *  and Delete for the person's own. */
export function AiReportPreview({ report, onClose, onDelete, onWork }: {
  report: { id: number; name: string; form: string | null };
  onClose: () => void;
  /** Delete the report — the person's own. Asks first. */
  onDelete?: () => void;
  /** Open the report beside the chat, to change it with the assistant — the person's own. */
  onWork?: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [at, setAt] = useState(0);
  const { view, error } = useReportView(report.id, String(attempt));
  const title = report.form ?? report.name;
  return (
    <Modal icon={report.form ? ClipboardList : FileSpreadsheet} tone="ai" title={title} sub={view ? (report.form ? `The form ${report.name} fills in` : reportLine(view)) : report.form ? `The form ${report.name} fills in` : undefined} onClose={onClose} width="max-w-6xl" focusField={false}>
      {error && !view ? (
        <ErrorState title="The report could not be shown" detail={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : !view ? (
        <TableSkeleton rows={8} cols={6} />
      ) : (
        <div className="space-y-2">
          {view.preview && <SheetView preview={view.preview} label={title} at={at} onAt={setAt} />}
          {view.note && <Note msg={{ ok: false, text: view.note }} />}
          <LayoutView view={view} />
          {!view.preview && !view.layout && !view.note && <EmptyState compact icon={FileSpreadsheet} title="Nothing to show" hint="This report keeps no sheets and no layout." />}
        </div>
      )}
      <ModalActions>
        {onDelete && <button type="button" className="btn btn-sm btn-danger" onClick={onDelete}><Trash2 size={14} aria-hidden /> Delete</button>}
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>Close</button>
        {onWork && <button type="button" className="btn btn-sm btn-secondary" onClick={onWork}><Wand2 size={14} aria-hidden /> Change with AI</button>}
        {report.form && <a className="btn btn-sm btn-primary" href={reportFormHref(report.id)} download={report.form}><Download size={14} aria-hidden /> Download</a>}
      </ModalActions>
    </Modal>
  );
}
