"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Download, FileImage, FileSpreadsheet, FileText, MessageSquareText, Minus, Plus, RotateCw, Scan } from "lucide-react";
import { Modal } from "@/components/Modal";
import { IconButton, Segmented } from "@/components/primitives";
import { TableFrame, TableEmpty } from "@/components/DataTable";
import { uploadExt } from "@/lib/domain/uploadFiles";
import { columnName } from "@/lib/domain/sheetPreview";
import { formatQty } from "@/lib/domain/format";
import type { RecordedFile } from "@/lib/server/tracking";
import type { PaperPreview } from "@/lib/server/paperPreview";

// A recording's papers shown inside the app (Beda 14-12: never a new browser tab): a photo to zoom, pan and turn, a PDF
// in a frame, a sheet (.xlsx / .csv) as a table, and the words the rows were read from; Download stays beside it.

type Kind = "image" | "pdf" | "sheet" | "other";
const kindOf = (name: string): Kind => {
  const ext = uploadExt(name);
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"].includes(ext)) return "image";
  if (ext === ".pdf") return "pdf";
  if ([".xlsx", ".xls", ".csv"].includes(ext)) return "sheet";
  return "other";
};

/** A paper's icon by its kind. */
export function PaperIcon({ name, size = 14 }: { name: string; size?: number }) {
  const k = kindOf(name);
  return k === "sheet" ? <FileSpreadsheet size={size} aria-hidden /> : k === "pdf" || k === "other" ? <FileText size={size} aria-hidden /> : <FileImage size={size} aria-hidden />;
}

const WORDS = "__words__";

export function PaperViewer({ files, text, start = 0, sub, onClose }: {
  files: readonly RecordedFile[];
  /** the words the rows were read from (a message, a photo's caption), when kept */
  text?: string | null;
  /** the file shown first (an index of `files`); past them, the words */
  start?: number;
  sub?: ReactNode;
  onClose: () => void;
}) {
  const items = [...files.map((f, i) => ({ key: String(i), name: f.name, file: f as RecordedFile | null })), ...(text ? [{ key: WORDS, name: "Words", file: null }] : [])];
  const [pick, setPick] = useState(items[Math.min(start, items.length - 1)]?.key ?? WORDS);
  const item = items.find((i) => i.key === pick) ?? items[0];
  const f = item?.file ?? null;
  return (
    <Modal title={item?.name ?? "Paper"} sub={sub} icon={f ? (kindOf(f.name) === "sheet" ? FileSpreadsheet : kindOf(f.name) === "image" ? FileImage : FileText) : MessageSquareText} width="max-w-6xl" focusField={false} onClose={onClose}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {items.length > 1 && (
          <Segmented className="max-w-full overflow-x-auto" label="The papers of this recording" value={pick} onChange={setPick} options={items.map((i) => ({
            value: i.key, label: i.name, word: <span className="paper-tab">{i.name}</span>,
            icon: i.file ? <PaperIcon name={i.name} /> : <MessageSquareText size={14} aria-hidden />,
          }))} />
        )}
        {f?.url && <a href={f.url} download={f.name} className="btn btn-secondary btn-sm ms-auto"><Download size={13} aria-hidden />Download</a>}
      </div>
      {!item ? <TableEmpty title="Nothing kept for this recording" />
        : !f ? <pre className="paper-words">{text}</pre>
          : !f.url ? <TableEmpty title="This file was not kept" hint="Only its name was recorded." />
            : <FileView key={f.url} url={f.url} name={f.name} />}
    </Modal>
  );
}

function FileView({ url, name }: { url: string; name: string }) {
  const k = kindOf(name);
  if (k === "image") return <ImageView url={url} name={name} />;
  if (k === "pdf") return (
    <>
      <iframe src={url} title={name} className="paper-frame" />
      <p className="mt-2 text-fine text-muted">A phone that does not show the PDF here opens it with Download.</p>
    </>
  );
  if (k === "sheet") return <SheetView url={url} />;
  return <TableEmpty title="This kind of file is not shown in the app" hint="Download it to open it." />;
}

const ZOOMS = [1, 1.5, 2, 3, 4];

/** A photo fitted to the window; zoom in (or click it) to read it, drag or scroll to move, turn it when it was taken
 *  sideways. */
function ImageView({ url, name }: { url: string; name: string }) {
  const [zoom, setZoom] = useState(0); // index of ZOOMS; 0 = fit
  const [turn, setTurn] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const z = ZOOMS[zoom];
  const sideways = turn % 180 !== 0;
  useEffect(() => { box.current?.scrollTo({ left: 0, top: 0 }); }, [turn]);
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || !box.current) return; // a finger scrolls the box itself
    drag.current = { x: e.clientX, y: e.clientY, left: box.current.scrollLeft, top: box.current.scrollTop, moved: false };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !box.current) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.moved = true;
    box.current.scrollLeft = d.left - (e.clientX - d.x);
    box.current.scrollTop = d.top - (e.clientY - d.y);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) setZoom((v) => (v === 0 ? 2 : 0)); // a click: fit ↔ 2×
  };
  return (
    <>
      <div className="mb-2 flex items-center justify-center gap-1">
        <IconButton icon={Minus} label="Zoom out" disabled={zoom === 0} onClick={() => setZoom((v) => Math.max(0, v - 1))} />
        <span className="tabnum text-fine text-muted w-12 text-center" aria-live="polite">{zoom === 0 ? "Fit" : `${formatQty(z * 100)}%`}</span>
        <IconButton icon={Plus} label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom((v) => Math.min(ZOOMS.length - 1, v + 1))} />
        <IconButton icon={Scan} label="Fit to the window" disabled={zoom === 0} onClick={() => setZoom(0)} />
        <IconButton icon={RotateCw} label="Turn right" onClick={() => setTurn((t) => (t + 90) % 360)} />
      </div>
      <div ref={box} className={`paper-image ${zoom ? "zoomed" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => { drag.current = null; }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a kept paper behind the app's own check, not an optimised asset */}
        <img src={url} alt={name} draggable={false}
          style={zoom ? { width: `${z * 100}%`, maxWidth: "none", maxHeight: "none", transform: `rotate(${turn}deg)` } : { transform: `rotate(${turn}deg)`, ...(sideways ? { maxWidth: "70dvh", maxHeight: "100%" } : {}) }} />
      </div>
    </>
  );
}

/** A sheet paper as a table, sheet by sheet, as the server read it (lib/server/paperPreview.ts). */
function SheetView({ url }: { url: string }) {
  const [data, setData] = useState<PaperPreview | null>(null);
  const [sheet, setSheet] = useState(0);
  useEffect(() => {
    let live = true;
    fetch(`${url}/preview`).then((r) => r.json() as Promise<PaperPreview>).catch(() => ({ error: "The sheet could not be loaded: download it to open it." }))
      .then((d) => { if (live) setData(d); });
    return () => { live = false; };
  }, [url]);
  if (!data) return <p className="text-muted text-center py-8">Reading the sheet…</p>;
  if ("error" in data) return <TableEmpty title="The sheet is not shown here" hint={data.error} />;
  const s = data.sheets[Math.min(sheet, data.sheets.length - 1)];
  if (!s) return <TableEmpty title="The file has no sheet" />;
  return (
    <>
      {data.sheets.length > 1 && (
        <div className="mb-2"><Segmented label="Sheets" value={String(sheet)} onChange={(v) => setSheet(Number(v))} options={data.sheets.map((x, i) => ({ value: String(i), label: x.name }))} /></div>
      )}
      {s.rows.length === 0 ? <TableEmpty title="This sheet is empty" /> : (
        <TableFrame card density="own" className="paper-sheet">
          <table className="erp-table grid-lines border-collapse">
            <thead><tr><th><span className="sr-only">Row</span></th>{s.rows[0].map((_, c) => <th key={c}>{columnName(c)}</th>)}</tr></thead>
            <tbody>{s.rows.map((row, r) => <tr key={r}><th scope="row" className="tabnum text-muted">{r + 1}</th>{row.map((v, c) => <td key={c}>{v}</td>)}</tr>)}</tbody>
          </table>
        </TableFrame>
      )}
      {(s.moreRows > 0 || s.moreCols > 0) && (
        <p className="mt-2 text-fine text-muted">
          The first {formatQty(s.rows.length)} rows{s.moreCols > 0 ? ` and ${s.rows[0]?.length ?? 0} columns` : ""} are shown
          {s.moreRows > 0 ? ` (${formatQty(s.moreRows)} more rows)` : ""}{s.moreCols > 0 ? ` (${formatQty(s.moreCols)} more columns)` : ""}: Download for the whole file.
        </p>
      )}
    </>
  );
}
