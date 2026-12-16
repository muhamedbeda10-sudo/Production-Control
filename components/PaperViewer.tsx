"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Download, FileImage, FileSpreadsheet, FileText, MessageSquareText, Minus, Plus, RotateCw, Scan, X } from "lucide-react";
import { Modal } from "@/components/Modal";
import { FILL_BESIDE } from "@/components/TableFill";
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

type ViewerProps = {
  files: readonly RecordedFile[];
  /** the words the rows were read from (a message, a photo's caption), when kept */
  text?: string | null;
  /** the file shown first (an index of `files`); past them, the words */
  start?: number;
  sub?: ReactNode;
  onClose: () => void;
  /** The row's place on the paper (#931): its file shown, zoomed onto the row's band and the band marked. */
  focus?: { file: number; top: number; bottom: number } | null;
  /** The page's own buttons in the papers' bar (the review mark). */
  actions?: ReactNode;
};

/** The viewer's papers: each kept file, then the words. */
function usePapers({ files, text, start = 0, focus }: ViewerProps) {
  const items = [...files.map((f, i) => ({ key: String(i), name: f.name, file: f as RecordedFile | null })), ...(text ? [{ key: WORDS, name: "Words", file: null }] : [])];
  const [pick, setPick] = useState(items[Math.min(start, items.length - 1)]?.key ?? WORDS);
  // another file asked of the same paper (its link) brings it up
  const [startWas, setStartWas] = useState(start);
  if (start !== startWas) { setStartWas(start); setPick(items[Math.min(start, items.length - 1)]?.key ?? WORDS); }
  // a row's place on another file of the paper brings that file up
  const [focusFile, setFocusFile] = useState(focus?.file);
  if (focus && focus.file !== focusFile) { setFocusFile(focus.file); if (items[focus.file]?.file) setPick(String(focus.file)); }
  const item = items.find((i) => i.key === pick) ?? items[0];
  const f = item?.file ?? null;
  const icon = f ? (kindOf(f.name) === "sheet" ? FileSpreadsheet : kindOf(f.name) === "image" ? FileImage : FileText) : MessageSquareText;
  return { items, pick, setPick, item, f, icon };
}

/** The papers of a recording over the page (the phone; a dialog). */
export function PaperViewer(props: ViewerProps) {
  const p = usePapers(props);
  return (
    <Modal title={p.item?.name ?? "Paper"} sub={props.sub} icon={p.icon} width="max-w-6xl" focusField={false} onClose={props.onClose}>
      <PaperBody {...p} text={props.text} focus={props.focus} actions={props.actions} />
    </Modal>
  );
}

/** Room for the paper beside the page (the design system's large screens); a phone opens it over the page. */
const DOCK_QUERY = "(min-width: 1024px)";
export function usePaperDockRoom() {
  return useSyncExternalStore(
    (on) => { const m = window.matchMedia(DOCK_QUERY); m.addEventListener("change", on); return () => m.removeEventListener("change", on); },
    () => window.matchMedia(DOCK_QUERY).matches,
    () => false,
  );
}

const DOCK_KEY = "paperDock.width";
const DOCK_MIN = 320, DOCK_DEFAULT = 560;
const dockMax = () => Math.max(DOCK_MIN, Math.round(window.innerWidth * 0.7));
const clampDock = (w: number) => Math.min(dockMax(), Math.max(DOCK_MIN, Math.round(w)));

/** The papers of a recording docked beside the page's content (Beda 16-12, #895): read the paper while working on the
 *  rows; a press on the page leaves it open, another paper replaces it, its edge is dragged (or moved with the arrow
 *  keys) to size it and the width is kept on the device. Not a dialog: the page stays usable beside it. */
export function PaperDock(props: ViewerProps) {
  const p = usePapers(props);
  // drawn on the client only (no room is known on the server: usePaperDockRoom), so the kept width is read at once
  const [width, setWidth] = useState(() => {
    try { return clampDock(Number(localStorage.getItem(DOCK_KEY)) || DOCK_DEFAULT); } catch { return clampDock(DOCK_DEFAULT); }
  });
  // the panel fills the window from where it stands down to the bottom (above the page's own scroll it stands lower
  // than its sticky place under the bar)
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    // its foot on the line a table let down to the window ends on (components/TableFill: the page's bottom padding)
    const main = el.closest("main");
    const fit = () => {
      const pad = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 12;
      el.style.height = `${Math.max(240, window.innerHeight - Math.max(0, el.getBoundingClientRect().top) - pad)}px`;
    };
    fit();
    window.addEventListener("scroll", fit, { passive: true, capture: true });
    window.addEventListener("resize", fit);
    return () => { window.removeEventListener("scroll", fit, { capture: true }); window.removeEventListener("resize", fit); };
  }, []);
  const keep = (w: number) => { try { localStorage.setItem(DOCK_KEY, String(w)); } catch { /* kept for this visit only */ } };
  const drag = useRef<{ x: number; w: number } | null>(null);
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, w: width };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current) setWidth(clampDock(drag.current.w + drag.current.x - e.clientX)); // the edge is on the left
  };
  const up = () => { if (drag.current) keep(width); drag.current = null; };
  const key = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 80 : 20;
    const next = e.key === "ArrowLeft" ? width + step : e.key === "ArrowRight" ? width - step : null;
    if (next === null) return;
    e.preventDefault();
    const w = clampDock(next);
    setWidth(w);
    keep(w);
  };
  const Icon = p.icon;
  return (
    <aside ref={panel} className="paper-dock" style={{ width }} {...{ [FILL_BESIDE]: "" }} aria-label={`Paper: ${p.item?.name ?? "Paper"}`}>
      <div role="separator" aria-orientation="vertical" aria-label="Paper panel width" aria-valuenow={width} aria-valuemin={DOCK_MIN} tabIndex={0}
        className="paper-dock-edge" title="Drag to widen or narrow the paper" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} />
      <div className="paper-dock-head">
        <Icon size={16} aria-hidden className="shrink-0 text-brand-ink" />
        <div className="min-w-0">
          <div className="paper-dock-title" role="heading" aria-level={2}>{p.item?.name ?? "Paper"}</div>
          {props.sub && <div className="text-fine text-muted">{props.sub}</div>}
        </div>
        <IconButton className="ms-auto" icon={X} label="Close the paper" onClick={props.onClose} />
      </div>
      <div className="paper-dock-body"><PaperBody {...p} text={props.text} focus={props.focus} actions={props.actions} /></div>
    </aside>
  );
}

function PaperBody({ items, pick, setPick, item, f, text, focus, actions }: ReturnType<typeof usePapers> & Pick<ViewerProps, "text" | "focus" | "actions">) {
  const band = focus && String(focus.file) === pick ? focus : null;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {actions}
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
            : <FileView key={f.url} url={f.url} name={f.name} band={band} />}
    </>
  );
}

type Band = { top: number; bottom: number } | null;

function FileView({ url, name, band }: { url: string; name: string; band: Band }) {
  const k = kindOf(name);
  if (k === "image") return <ImageView url={url} name={name} band={band} />;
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
 *  sideways. Its size is laid out turned (a CSS turn alone keeps the unturned box, so a corner could not be scrolled to). */
function ImageView({ url, name, band }: { url: string; name: string; /** a row's band on the photo: zoomed onto and marked (#931) */ band: Band }) {
  const [zoom, setZoom] = useState(0); // index of ZOOMS; 0 = fit
  const [turn, setTurn] = useState(0);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const sideways = turn % 180 !== 0;
  // a row's band: the photo at 2× (when it fits the window), its band brought to the middle; else the top left
  const bandKey = band ? `${band.top}|${band.bottom}` : "";
  const [zoomedFor, setZoomedFor] = useState("");
  if (bandKey && bandKey !== zoomedFor) { setZoomedFor(bandKey); if (zoom === 0) setZoom(2); }
  // the turned photo's size on screen: fitted to the box, then zoomed
  const size = nat && room ? (() => {
    const w = sideways ? nat.h : nat.w, h = sideways ? nat.w : nat.h;
    const scale = Math.min(room.w / w, room.h / h, 1) * ZOOMS[zoom];
    return { w: w * scale, h: h * scale, imgW: nat.w * scale, imgH: nat.h * scale };
  })() : null;
  const showBand = !!band && !sideways && turn === 0;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (showBand && size && band) el.scrollTo({ left: Math.max(0, (size.w - el.clientWidth) / 2), top: Math.max(0, ((band.top + band.bottom) / 2) * size.h - el.clientHeight / 2), behavior: "smooth" });
    else el.scrollTo({ left: 0, top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn, zoom, bandKey, size?.h]);
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    // a finger scrolls the box itself; a press on the scroll bar is not a drag
    if (e.pointerType !== "mouse" || !box.current || !(e.target instanceof HTMLImageElement)) return;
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
        <span className="tabnum text-fine text-muted w-12 text-center" aria-live="polite">{zoom === 0 ? "Fit" : `${formatQty(ZOOMS[zoom] * 100)}%`}</span>
        <IconButton icon={Plus} label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom((v) => Math.min(ZOOMS.length - 1, v + 1))} />
        <IconButton icon={Scan} label="Fit to the window" disabled={zoom === 0} onClick={() => setZoom(0)} />
        <IconButton icon={RotateCw} label="Turn right" onClick={() => setTurn((t) => (t + 90) % 360)} />
      </div>
      <div ref={box} className={`paper-image ${zoom ? "zoomed" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => { drag.current = null; }}>
        <div className="paper-image-turned" style={size ? { width: size.w, height: size.h } : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a kept paper behind the app's own check, not an optimised asset */}
          <img src={url} alt={name} draggable={false} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={size ? { width: size.imgW, height: size.imgH, transform: `translate(-50%, -50%) rotate(${turn}deg)` } : { visibility: "hidden" }} />
          {showBand && size && band && <div className="paper-band" style={{ top: `${band.top * 100}%`, height: `${(band.bottom - band.top) * 100}%` }} aria-hidden />}
        </div>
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
