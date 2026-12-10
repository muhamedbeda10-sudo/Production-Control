"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronDown, FileSpreadsheet } from "lucide-react";
import { TableFrame } from "@/components/DataTable";
import { downloadXlsx } from "@/components/ExportButton";
import { PRINT_PORTRAIT_WIDTH, printZoom } from "@/lib/domain/aiPrintFit";
import { TABLE_FOLD_AT } from "@/lib/domain/aiTable";
import { bandsOf, parseAiTable, tableSheet, type AiTableCell } from "@/lib/domain/aiTableBlock";
import { Badge, STATUS_TONE } from "@/components/Badge";

// A sheet the assistant put in its answer (a ```table block,
// lib/domain/aiTableBlock.ts) — drawn as the app's own screens draw theirs:
// the columns' groups as coloured bands over the heads (the product colours
// of the Plan Tracker), the first column pinned while a wide sheet scrolls
// inside its frame, figures on the end side with tabular digits, a tone on a
// cell or a row in the app's status colours, a pill beside a value, a Total
// row at the foot. A long sheet folds to its first rows with a button for
// the rest (a printout shows them all), and every sheet exports to Excel as
// it prints — the bands, the tones, the Total row (tableSheet). On
// paper a sheet runs the whole width of the page; one too wide for it cannot
// scroll, so it is scaled down just enough to fit (lib/domain/aiPrintFit.ts:
// the table is measured as the print starts and --print-zoom set on it;
// globals.css applies it in print). A report's print sheet fits its own
// sheets, choosing the page's direction with them (components/AiPrint.tsx).

/** A short sheet prints whole on one page; a longer one flows across pages. */
const PRINT_KEEP_ROWS = 20;

/** A table's own width, nothing stretched: every cell on its one line
 *  ("max-content"), or wrapped as far as its words allow ("min-content"). */
export function naturalWidth(table: HTMLTableElement, as: "max-content" | "min-content" = "max-content"): number {
  const was = table.style.width;
  table.style.width = as;
  const width = table.offsetWidth;
  table.style.width = was;
  return width;
}

export function AiTableBlock({ source, streaming }: { source: string; streaming: boolean }) {
  const spec = useMemo(() => parseAiTable(source), [source]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const table = useRef<HTMLTableElement>(null);
  // how far the sheet must shrink to fit a printed page, measured as a print
  // of the screen starts — a report's print sheet fits its own sheets, and
  // is the only thing on its printout
  useEffect(() => {
    const fit = () => {
      const t = table.current;
      if (!t || document.documentElement.classList.contains("ai-printing")) return;
      t.style.setProperty("--print-zoom", String(printZoom(naturalWidth(t), PRINT_PORTRAIT_WIDTH)));
    };
    window.addEventListener("beforeprint", fit);
    return () => window.removeEventListener("beforeprint", fit);
  }, []);
  if ("error" in spec) {
    if (streaming) return <div className="my-3 h-24 rounded-xl border border-dashed grid place-items-center text-sm text-muted">Laying out a table…</div>;
    return (
      <details className="text-xs text-muted my-2">
        <summary>A table could not be drawn — {spec.error}</summary>
        <pre className="whitespace-pre-wrap ltr mt-1">{source}</pre>
      </details>
    );
  }
  const bands = bandsOf(spec);
  const grouped = spec.groups.length > 0;
  const folded = spec.rows.length > TABLE_FOLD_AT && !open;
  return (
    <figure className={`my-3 ai-tbl-wrap ${folded ? "ai-tbl-folded" : ""} ${spec.rows.length <= PRINT_KEEP_ROWS ? "print-keep" : ""}`} dir={spec.dir}>
      {spec.title && <figcaption className="ai-tbl-title">{spec.title}</figcaption>}
      <TableFrame card className="ai-tbl-frame">
        <table ref={table} className={`ai-tbl w-full ${spec.frozen ? "ai-tbl-frozen" : ""}`}>
          <thead>
            {grouped && (
              <tr className="ai-tbl-band">
                {bands.map((b, i) => (
                  <th
                    key={i}
                    colSpan={b.span}
                    scope="colgroup"
                    className={b.group ? "ai-tbl-grp" : ""}
                    style={b.group?.color ? ({ "--grp": b.group.color } as CSSProperties) : undefined}
                    title={b.group?.short && b.group.label !== b.group.short ? b.group.label : undefined}
                  >
                    {b.group && (
                      <>
                        {b.group.short && <b>{b.group.short}</b>}
                        {b.group.short ? <span className="ai-tbl-grp-name"> {b.group.label}</span> : b.group.label}
                      </>
                    )}
                  </th>
                ))}
              </tr>
            )}
            <tr>
              {spec.columns.map((c, i) => (
                <th key={c.key} scope="col" className={`${cellClass(spec.numeric[i], c.align)}${spec.frozen && i === 0 ? " stick" : ""}`}>
                  {c.label}
                  {c.unit && <span className="dt-unit">{c.unit}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {spec.rows.map((r, ri) => (
              <tr key={ri} className={`${ri >= TABLE_FOLD_AT ? "ai-tbl-over" : ""} ${r.tone ? `ai-tbl-row-${r.tone}` : ""} ${r.bold ? "font-bold" : ""}`}>
                {r.cells.map((cell, ci) => <Cell key={ci} cell={cell} className={cellClass(spec.numeric[ci], spec.columns[ci].align)} />)}
              </tr>
            ))}
          </tbody>
          {spec.totals && (
            <tfoot>
              <tr className="ai-tbl-total">
                {spec.totals.cells.map((cell, ci) => <Cell key={ci} cell={cell} className={cellClass(spec.numeric[ci], spec.columns[ci].align)} />)}
              </tr>
            </tfoot>
          )}
        </table>
      </TableFrame>
      <div className="md-table-foot no-print">
        {spec.note && <span className="text-muted" dir="auto">{spec.note}</span>}
        <span className="text-muted tabnum">{spec.rows.length} row{spec.rows.length === 1 ? "" : "s"}</span>
        {spec.rows.length > TABLE_FOLD_AT && (
          <button type="button" className="btn btn-ghost btn-sm text-xs" onClick={() => setOpen((v) => !v)} aria-expanded={!folded}>
            <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
            {folded ? `Show all ${spec.rows.length}` : `Show the first ${TABLE_FOLD_AT}`}
          </button>
        )}
        {spec.rows.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm text-xs"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                // the sheet as it prints: its bands, its tones, its title over it
                const { rows, ...dress } = tableSheet(spec);
                await downloadXlsx(rows, `${(spec.title ?? "ai-table").replace(/[\\/:*?"<>|]+/g, " ").trim() || "ai-table"}.xlsx`, "Data", { ...dress, ...(spec.title && { style: { title: spec.title, ...(spec.note && { subtitle: spec.note }) } }) });
              } finally { setBusy(false); }
            }}
            title="Export this table to Excel, as it prints"
          >
            <FileSpreadsheet size={13} className="text-ok-fg" aria-hidden /> {busy ? "Preparing…" : "Excel"}
          </button>
        )}
      </div>
      {spec.note && <figcaption className="print-only text-xs text-muted" dir="auto">{spec.note}</figcaption>}
    </figure>
  );
}

/** A cell's side: figures on the end side, text on the start, as told. */
function cellClass(numeric: boolean, align: "start" | "end" | "center" | null): string {
  if (align === "center") return "text-center";
  return (align === "end" || (align === null && numeric)) ? "num ltr" : "";
}

function Cell({ cell, className }: { cell: AiTableCell; className: string }) {
  const tone = cell.tone ? ` ai-tbl-${cell.tone}` : "";
  return (
    <td className={`${className}${tone}`} title={cell.note ?? undefined} dir={cell.text && /[؀-ۿ]/.test(cell.text) ? "rtl" : undefined}>
      {cell.text}
      {cell.pill && <Badge tone={STATUS_TONE[cell.tone ?? "muted"]} className="ai-tbl-pill">{cell.pill}</Badge>}
    </td>
  );
}
