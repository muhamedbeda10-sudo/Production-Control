"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Loader2, Search, TriangleAlert } from "lucide-react";
import { colLetter } from "@/lib/domain/dailySheet";
import {
  PREVIEW_HEAD_H, PREVIEW_MAX_COLS, PREVIEW_MAX_ROWS, PREVIEW_ROWHEAD_W, PREVIEW_ROW_H,
  previewBook, previewBoxes, previewCover, previewFind, previewSheetIndex, previewWindow, type PreviewSheet,
} from "@/lib/domain/sheetPreview";

// The uploaded workbook, drawn as Excel shows it — its sheets, the column
// letters and row numbers, the merged headings — for the daily report's popup
// (components/DailySheetImport.tsx): a line read off the report is checked
// against the sheet without leaving the popup, and a line's "row" opens the
// sheet on that row. Read only, in the browser, from the file already picked
// (the Excel reader loads on the first look). Only the cells in view are
// drawn, so a long sheet scrolls as a short one does.

/** A row to open the sheet on: a line's sheet and row (1-based); `n` changes with every ask. */
export interface SheetFocus { sheet: string; row: number; n: number }

interface Mark { sheet: number; r: number; c?: number; n: number }
/** A merged range wider than this (px) is not centred: its middle would sit outside the view. */
const WIDE = 560;

async function readBook(file: File): Promise<PreviewSheet[]> {
  const [XLSX, data] = await Promise.all([import("xlsx"), file.arrayBuffer()]);
  // the day-month order the plant writes; formulas and styles are not drawn
  const wb = XLSX.read(new Uint8Array(data), { sheetRows: PREVIEW_MAX_ROWS, dateNF: "dd/mm/yyyy", cellFormula: false, cellHTML: false });
  return previewBook(wb);
}

export function SheetPreview({ file, focus, shown }: { file: File; focus: SheetFocus | null; shown: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const asks = useRef(0);
  const shownMark = useRef(0);
  const [load, setLoad] = useState<{ of: File; sheets?: PreviewSheet[]; error?: string } | null>(null);
  const [active, setActive] = useState(0);
  const [mark, setMark] = useState<Mark | null>(null);
  const [seen, setSeen] = useState(0);
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const [size, setSize] = useState({ h: 0, w: 0 });
  const [query, setQuery] = useState("");
  const [hit, setHit] = useState(-1);
  const find = useDeferredValue(query);

  useEffect(() => {
    let gone = false;
    readBook(file).then(
      (sheets) => { if (!gone) setLoad({ of: file, sheets }); },
      () => { if (!gone) setLoad({ of: file, error: "This file could not be opened as a workbook here." }); },
    );
    return () => { gone = true; };
  }, [file]);

  const sheets = load?.of === file ? load.sheets : undefined;
  const error = load?.of === file ? load.error : undefined;

  // a line's row asked for: its sheet, that row marked
  if (sheets && focus && focus.n !== seen) {
    setSeen(focus.n);
    const i = previewSheetIndex(sheets, focus.sheet);
    const at = i >= 0 ? i : Math.min(active, sheets.length - 1);
    if (at !== active) setActive(at);
    setMark(focus.row > 0 ? { sheet: at, r: focus.row - 1, n: focus.n } : null);
  }

  const sheet = sheets?.[Math.min(active, (sheets?.length ?? 1) - 1)];
  const cover = useMemo(() => (sheet ? previewCover(sheet) : new Map<number, number>()), [sheet]);
  const win = useMemo(() => (sheet ? previewWindow(sheet, scroll.top, scroll.left, size.h - PREVIEW_HEAD_H, size.w - PREVIEW_ROWHEAD_W) : null), [sheet, scroll, size]);
  const boxes = useMemo(() => (sheet && win ? previewBoxes(sheet, cover, win) : []), [sheet, cover, win]);
  const hits = useMemo(() => (sheet ? previewFind(sheet, find) : []), [sheet, find]);
  const q = find.trim().toLowerCase();

  // the popup's size, and its changes (a phone turned, the window resized, the tab shown)
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setSize((s) => (s.h === box.clientHeight && s.w === box.clientWidth ? s : { h: box.clientHeight, w: box.clientWidth })));
    ro.observe(box);
    return () => ro.disconnect();
  }, [sheets]);

  // the marked row (a line's, a search hit) brought to the middle of the view
  useEffect(() => {
    const box = boxRef.current;
    // once per ask: coming back to the tab keeps the place the person scrolled to
    if (!box || !shown || !sheet || !mark || mark.sheet !== active || shownMark.current === mark.n) return;
    shownMark.current = mark.n;
    box.scrollTop = Math.max(0, mark.r * PREVIEW_ROW_H - (box.clientHeight - PREVIEW_HEAD_H - PREVIEW_ROW_H) / 2);
    if (mark.c !== undefined) {
      const left = sheet.starts[mark.c] ?? 0;
      const room = box.clientWidth - PREVIEW_ROWHEAD_W;
      if (left < box.scrollLeft || left + (sheet.widths[mark.c] ?? 0) > box.scrollLeft + room) box.scrollLeft = Math.max(0, left - room / 3);
    }
  }, [mark, shown, sheet, active]);

  function onScroll(e: React.UIEvent<HTMLDivElement>) {
    // by whole rows and coarse columns: the cells are redrawn when the view moves past them, not on every pixel
    const top = Math.floor(e.currentTarget.scrollTop / PREVIEW_ROW_H) * PREVIEW_ROW_H;
    const left = Math.floor(e.currentTarget.scrollLeft / 48) * 48;
    setScroll((s) => (s.top === top && s.left === left ? s : { top, left }));
  }

  function pick(i: number) {
    setActive(i);
    setHit(-1);
    boxRef.current?.scrollTo(0, 0);
    setScroll({ top: 0, left: 0 });
  }

  function step(by: 1 | -1) {
    if (hits.length === 0) return;
    const i = (hit + by + hits.length) % hits.length;
    setHit(i);
    setMark({ sheet: active, r: hits[i].r, c: hits[i].c, n: --asks.current });
  }

  if (error) return <p role="alert" hidden={!shown} className="flex items-center gap-2 p-4 text-sm text-warn-fg"><TriangleAlert size={15} aria-hidden /> {error}</p>;
  if (!sheets || !sheet) return <p hidden={!shown} className="flex items-center gap-2 p-4 text-sm text-muted" role="status"><Loader2 size={15} className="animate-spin" aria-hidden /> Opening the sheet…</p>;

  const total = sheet.starts[sheet.cols] ?? 0;
  const marked = mark && mark.sheet === active ? mark : null;
  const cols: number[] = [];
  const rows: number[] = [];
  if (win) {
    for (let c = win.c0; c < win.c1; c++) cols.push(c);
    for (let r = win.r0; r < win.r1; r++) rows.push(r);
  }

  return (
    <div className="xls" hidden={!shown}>
      <div className="xls-bar">
        <div className="xls-tabs" role="tablist" aria-label="The workbook's sheets">
          {sheets.map((s, i) => (
            <button key={`${i}:${s.name}`} type="button" role="tab" aria-selected={i === active} className={`chip ${i === active ? "chip-on" : ""}`} onClick={() => pick(i)} title={s.hidden ? `${s.name} — hidden in Excel` : s.name}>
              <span className="max-w-[14rem] truncate" dir="auto">{s.name}</span>
              {s.hidden && <span className="font-normal opacity-70">hidden</span>}
            </button>
          ))}
        </div>
        <div className="xls-find" role="search">
          <Search size={13} className="shrink-0 text-muted" aria-hidden />
          <input
            className="xls-find-input" type="search" value={query} placeholder="Find on this sheet…" aria-label="Find on this sheet"
            onChange={(e) => { setQuery(e.target.value); setHit(-1); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); } }}
          />
          {q && <span className="tabnum whitespace-nowrap text-xs text-muted" role="status">{hits.length === 0 ? "none" : `${hit >= 0 ? hit + 1 : "–"}/${hits.length}${hits.length >= 500 ? "+" : ""}`}</span>}
          <button type="button" className="icon-btn" onClick={() => step(-1)} disabled={hits.length === 0} aria-label="Previous match" title="Previous match (Shift+Enter)"><ChevronUp size={14} aria-hidden /></button>
          <button type="button" className="icon-btn" onClick={() => step(1)} disabled={hits.length === 0} aria-label="Next match" title="Next match (Enter)"><ChevronDown size={14} aria-hidden /></button>
        </div>
      </div>

      <div ref={boxRef} className="xls-box" dir="ltr" onScroll={onScroll} tabIndex={0} role="region" aria-label={`Sheet ${sheet.name}, as uploaded — read only`}>
        {sheet.rows === 0 ? <p className="p-4 text-sm text-muted">This sheet is empty.</p> : (
          <div className="xls-size" style={{ width: PREVIEW_ROWHEAD_W + total, height: PREVIEW_HEAD_H + sheet.rows * PREVIEW_ROW_H }}>
            <div className="xls-head" style={{ height: PREVIEW_HEAD_H }}>
              <div className="xls-corner" style={{ width: PREVIEW_ROWHEAD_W, height: PREVIEW_HEAD_H }} />
              {cols.map((c) => <div key={c} className="xls-col" style={{ left: PREVIEW_ROWHEAD_W + sheet.starts[c], width: sheet.widths[c], height: PREVIEW_HEAD_H }}>{colLetter(c)}</div>)}
            </div>
            <div className="xls-rows" style={{ width: PREVIEW_ROWHEAD_W, height: sheet.rows * PREVIEW_ROW_H }}>
              {rows.map((r) => <div key={r} className={`xls-row ${marked?.r === r ? "xls-row-on" : ""}`} style={{ top: r * PREVIEW_ROW_H, height: PREVIEW_ROW_H }}>{r + 1}</div>)}
            </div>
            <div className="xls-cells" style={{ left: PREVIEW_ROWHEAD_W, top: PREVIEW_HEAD_H, width: total, height: sheet.rows * PREVIEW_ROW_H }}>
              {marked && marked.r < sheet.rows && <div className="xls-band" style={{ top: marked.r * PREVIEW_ROW_H, height: PREVIEW_ROW_H }} aria-hidden />}
              {boxes.map((b) => {
                const t = b.cell?.t ?? "";
                const on = marked && marked.c === b.c && marked.r === b.r;
                const found = q !== "" && t.toLowerCase().includes(q);
                // a merged heading sits in the middle of its range — one wider than the view starts at its left, where it is seen
                const merged = b.height > PREVIEW_ROW_H || b.width > (sheet.widths[b.c] ?? 0);
                return (
                  <div
                    key={b.key}
                    className={`xls-cell${b.cell?.n ? " xls-num" : ""}${found ? " xls-found" : ""}${on ? " xls-at" : ""}`}
                    style={{ left: b.left, top: b.top, width: b.width, height: b.height, ...(merged && { lineHeight: `${b.height - 1}px` }), ...(merged && b.width <= WIDE && { textAlign: "center" }) }}
                    dir={t && !b.cell?.n ? "auto" : undefined}
                    title={t.length * 7 > b.width - 12 ? t : undefined}
                  >{t}</div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <p className="xls-foot">
        <span className="tabnum">{sheet.rows} row{sheet.rows === 1 ? "" : "s"} × {sheet.cols} column{sheet.cols === 1 ? "" : "s"}</span>
        <span>· the file as you uploaded it, read only</span>
        {sheet.cut && <span className="text-warn-fg">· a long sheet: only its first {PREVIEW_MAX_ROWS.toLocaleString("en")} rows and {PREVIEW_MAX_COLS} columns are shown</span>}
      </p>
    </div>
  );
}
