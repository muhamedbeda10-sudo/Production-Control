"use client";

import { useEffect, useRef, useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { downloadWorkbook, type SheetExtras } from "@/components/ExportButton";
import { exportFileName, screenSheet, type ReadCell } from "@/lib/domain/screenExport";
import { factoryDayISO } from "@/lib/domain/dates";

// Excel and PDF as two small icons at the end of a page's filter bar. They
// take what the page shows: the tables drawn after this bar (up to the next
// bar that has its own), with their filters, folds and hidden columns as they
// are on the screen — the cells are read off the page, the way the column
// chooser reads them. Excel writes one sheet a table in the house style — a
// table whose head has bands (Tank over its stages) with the bands over its
// columns, as it prints; PDF
// is the page's own print (its paper header and print layout), saved as PDF
// from the print dialog. A table opts out with data-no-export on it or on a
// parent; the icons hide where the bar has no table after it.

const SKIP = "svg, script, style, template, .sr-only, .no-print, [data-export-skip], input[type=checkbox], input[type=radio], button[aria-hidden=true]";

/** A cell's text as the reader sees it: a field's value, the words of its
 *  parts with a space between them; icons and screen-reader-only words left out. */
function textOf(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof HTMLElement)) return "";
  if (node.matches(SKIP) || node.hidden) return "";
  // a cell part that says what a sheet should carry in its place (an ISO day behind "Sun 4 Oct")
  if (node.dataset.export !== undefined) return ` ${node.dataset.export} `;
  // what the screen does not draw (a phone-only label, a print-only figure) is not read
  if (node.getClientRects().length === 0 && getComputedStyle(node).display !== "contents") return "";
  if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) return ` ${node.value} `;
  if (node instanceof HTMLSelectElement) return ` ${node.selectedOptions[0]?.textContent ?? ""} `;
  if (node.tagName === "BR") return " ";
  let out = "";
  node.childNodes.forEach((c) => { out += textOf(c); });
  return ` ${out} `;
}

const shown = (el: Element) => el.getClientRects().length > 0;

function readRows(rows: Iterable<HTMLTableRowElement>): ReadCell[][] {
  const out: ReadCell[][] = [];
  for (const row of rows) {
    if (!shown(row)) continue;
    out.push(Array.from(row.cells, (cell) => ({
      text: textOf(cell).replace(/\s+/g, " ").trim(),
      colSpan: cell.colSpan,
      rowSpan: cell.rowSpan,
      hidden: cell.hasAttribute("data-col-hidden"),
      // a head's column key and its calc (#890): the sheet writes a derived column as a formula
      ...(cell.dataset.exportCol || cell.dataset.col ? { col: cell.dataset.exportCol || cell.dataset.col } : {}),
      ...(cell.dataset.calc ? { calc: cell.dataset.calc } : {}),
    })));
  }
  return out;
}

/** A table as a sheet: its rows, named by its head, and its head's bands — null when it has none to give. */
export function sheetOfTable(t: HTMLTableElement): ({ rows: Record<string, unknown>[] } & SheetExtras) | null {
  let body = [...Array.from(t.tBodies, (b) => Array.from(b.rows)).flat(), ...Array.from(t.tFoot?.rows ?? [])];
  let head = Array.from(t.tHead?.rows ?? []);
  // a table with no <thead>: its leading rows of header cells are its head
  if (head.length === 0) {
    const n = body.findIndex((r) => !Array.from(r.cells).every((c) => c.tagName === "TH"));
    head = body.slice(0, n < 0 ? 0 : n);
    body = body.slice(head.length);
  }
  const sheet = screenSheet(readRows(head), readRows(body));
  return "error" in sheet ? null : sheet;
}

/** The tables this bar answers for: after it in the page, before the next bar's. */
function tablesOf(marker: HTMLElement): HTMLTableElement[] {
  const markers = Array.from(document.querySelectorAll<HTMLElement>("[data-table-export]"));
  const next = markers[markers.indexOf(marker) + 1];
  const scope = marker.closest("main") ?? document.body;
  return Array.from(scope.querySelectorAll("table")).filter((t) =>
    (marker.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
    (!next || (next.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_PRECEDING) !== 0) &&
    !t.parentElement?.closest("table, [data-no-export], [role=dialog]") &&
    !t.hasAttribute("data-no-export") &&
    shown(t),
  );
}

function pageTitle(): string {
  const h1 = document.querySelector("main h1")?.textContent?.trim();
  return h1 || document.title.split("·")[0].trim() || "table";
}

/** The page's own rows for Excel, in place of the tables' cells — where the
 *  sheet carries more than the screen does (an entry's every line). */
export interface ExportRows { rows: Record<string, unknown>[]; sheetName: string }

/** Excel and PDF of what the page shows — for the end of a filter bar. */
export function TableExport({ rows: own }: { rows?: ExportRows } = {}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [has, setHas] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // shown while a table is drawn after the bar; the page draws and redraws them
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const check = () => { frame = 0; setHas(tablesOf(el).length > 0); };
    check();
    // only a table coming or going matters — not the cells moving inside one
    const touchesTable = (m: MutationRecord) => [...m.addedNodes, ...m.removedNodes].some((n) => n instanceof Element && (n.tagName === "TABLE" || n.querySelector("table") !== null));
    const obs = new MutationObserver((list) => { if (!frame && list.some((m) => m.type === "attributes" || touchesTable(m))) frame = requestAnimationFrame(check); });
    // a view shown or hidden (a tab's section) changes what is drawn too
    obs.observe(el.closest("main") ?? document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    return () => { obs.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, []);

  async function toExcel() {
    const el = ref.current;
    if (!el) return;
    setError("");
    const title = pageTitle();
    const read: ({ label: string; rows: Record<string, unknown>[] } & SheetExtras)[] = own
      ? [{ label: own.sheetName, rows: own.rows }]
      : tablesOf(el).flatMap((t) => {
        const sheet = sheetOfTable(t);
        return sheet ? [{ ...sheet, label: t.getAttribute("aria-label") || t.caption?.textContent?.trim() || "" }] : [];
      });
    const filled = read.filter((s) => s.rows.length > 0);
    if (filled.length === 0) { setError("No rows to export"); return; }
    setBusy(true);
    try {
      // the workbook makes the names Excel's own (31 characters, each its own)
      const sheets = filled.map(({ label, ...s }, i) => ({ ...s, name: label || (filled.length === 1 ? title : `${title} ${i + 1}`) }));
      await downloadWorkbook(sheets, exportFileName(title, factoryDayISO(new Date()), "xlsx"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span ref={ref} data-table-export="" className={`no-print items-center gap-1 ${has ? "inline-flex" : "hidden"}`}>
      <button type="button" className="icon-btn" onClick={toExcel} disabled={busy} aria-label="Export to Excel — the rows shown" title={error || "Excel — the rows shown, as filtered"}>
        <FileSpreadsheet size={15} className={busy ? "animate-pulse text-ok-fg" : "text-ok-fg"} aria-hidden />
      </button>
      <button type="button" className="icon-btn" onClick={() => window.print()} aria-label="Export to PDF — the page as filtered" title="PDF — the page as filtered (Save as PDF in the print dialog)">
        <FileText size={15} className="text-bad-fg" aria-hidden />
      </button>
      {error && <span role="status" className="text-xs font-semibold text-bad-fg">{error}</span>}
    </span>
  );
}
