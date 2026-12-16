"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Download, FileImage, FileSpreadsheet, FileText, MessageSquareText, Minus, Plus, RotateCw, Scan, X } from "lucide-react";
import { Modal } from "@/components/Modal";
import { FILL_BESIDE } from "@/components/TableFill";
import { IconButton, Segmented } from "@/components/primitives";
import { TableEmpty } from "@/components/DataTable";
import { formatQty } from "@/lib/domain/format";
import { uploadExt } from "@/lib/domain/uploadFiles";
import { SheetGrid } from "@/components/SheetGrid";
import type { RecordedFile } from "@/lib/server/tracking";
import { namedFileUrl } from "@/lib/domain/download";
import type { PaperPreview } from "@/lib/server/paperPreview";

// the words view loads when a recording's words are shown (most papers open on their photo)
const PaperWordsView = dynamic(() => import("@/components/PaperWords").then((m) => m.PaperWordsView));
import dynamic from "next/dynamic";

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
  /** keeps a photo's turn (its index in `files`) so it opens upright next time (#930); none: the turn is not kept */
  onTurn?: (index: number, turn: number) => void;
  /** The row's place on the paper (#931): its file shown, zoomed onto the row's band and the band marked. */
  focus?: { file: number; top: number; bottom: number } | null;
  /** The page's own buttons in the papers' bar (the review mark). */
  actions?: ReactNode;
  /** The page's own pages, shown first, before the files and the words (a request's Request and Reply, #1023). */
  pages?: readonly PaperPage[];
  /** The panel's title in place of the file's name (a request's subject). */
  title?: string;
};

/** A page's own page in the viewer: its tab's name and what it shows. */
export type PaperPage = { key: string; name: string; icon?: ReactNode; body: ReactNode };

/** The viewer's papers: each kept file, then the words. */
function usePapers({ files, text, start = 0, focus, pages = [] }: ViewerProps) {
  const kept = [...files.map((f, i) => ({ key: String(i), name: f.name, file: f as RecordedFile | null, page: null as PaperPage | null })), ...(text ? [{ key: WORDS, name: "Words", file: null, page: null }] : [])];
  const items = [...pages.map((g) => ({ key: `page:${g.key}`, name: g.name, file: null, page: g as PaperPage | null })), ...kept];
  // the page's own first page opens first; a file asked (its link, a row's place) brings that file up
  const firstOf = (at: number) => (pages.length && !focus ? `page:${pages[0].key}` : kept[Math.min(at, kept.length - 1)]?.key ?? items[0]?.key ?? WORDS);
  const [pick, setPick] = useState(() => firstOf(start));
  const [startWas, setStartWas] = useState(start);
  if (start !== startWas) { setStartWas(start); setPick(firstOf(start)); }
  // a row's place on another file of the paper brings that file up
  const [focusFile, setFocusFile] = useState(focus?.file);
  if (focus && focus.file !== focusFile) { setFocusFile(focus.file); if (kept[focus.file]?.file) setPick(String(focus.file)); }
  const item = items.find((i) => i.key === pick) ?? items[0];
  const f = item?.file ?? null;
  const icon = f ? (kindOf(f.name) === "sheet" ? FileSpreadsheet : kindOf(f.name) === "image" ? FileImage : FileText) : item?.page ? FileText : MessageSquareText;
  return { items, pick, setPick, item, f, icon };
}

/** The papers of a recording over the page (the phone; a dialog). */
export function PaperViewer(props: ViewerProps) {
  const p = usePapers(props);
  return (
    <Modal title={props.title ?? p.item?.name ?? "Paper"} sub={props.sub} icon={p.icon} width="max-w-6xl" focusField={false} onClose={props.onClose}>
      <PaperBody {...p} text={props.text} onTurn={props.onTurn} focus={props.focus} actions={props.actions} />
    </Modal>
  );
}

/** Room for the paper beside the page (the design system's large screens); a phone opens it over the page. Null on
 *  the server, where it is not known: nothing is drawn there (a paper open from the address, `?paper=`, would portal). */
const DOCK_QUERY = "(min-width: 1024px)";
export function usePaperDockRoom(): boolean | null {
  return useSyncExternalStore<boolean | null>(
    (on) => { const m = window.matchMedia(DOCK_QUERY); m.addEventListener("change", on); return () => m.removeEventListener("change", on); },
    () => window.matchMedia(DOCK_QUERY).matches,
    () => null,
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
    <aside ref={panel} className="paper-dock" style={{ width }} {...{ [FILL_BESIDE]: "" }} aria-label={`Paper: ${props.title ?? p.item?.name ?? "Paper"}`}>
      <div role="separator" aria-orientation="vertical" aria-label="Paper panel width" aria-valuenow={width} aria-valuemin={DOCK_MIN} tabIndex={0}
        className="paper-dock-edge" title="Drag to widen or narrow the paper" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} />
      <div className="paper-dock-head">
        <Icon size={16} aria-hidden className="shrink-0 text-brand-ink" />
        <div className="min-w-0">
          <div className="paper-dock-title" role="heading" aria-level={2}>{props.title ?? p.item?.name ?? "Paper"}</div>
          {props.sub && <div className="text-fine text-muted">{props.sub}</div>}
        </div>
        <IconButton className="ms-auto" icon={X} label="Close the paper" onClick={props.onClose} />
      </div>
      <div className="paper-dock-body"><PaperBody {...p} text={props.text} onTurn={props.onTurn} focus={props.focus} actions={props.actions} /></div>
    </aside>
  );
}

function PaperBody({ items, pick, setPick, item, f, text, onTurn, focus, actions }: ReturnType<typeof usePapers> & Pick<ViewerProps, "text" | "onTurn" | "focus" | "actions">) {
  const band = focus && String(focus.file) === pick ? focus : null;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {actions}
        {items.length > 1 && (
          <Segmented className="max-w-full overflow-x-auto" label="The papers of this recording" value={pick} onChange={setPick} options={items.map((i) => ({
            value: i.key, label: i.name, word: <span className="paper-tab">{i.name}</span>,
            icon: i.page ? i.page.icon : i.file ? <PaperIcon name={i.name} /> : <MessageSquareText size={14} aria-hidden />,
          }))} />
        )}
        {f?.url && <a href={namedFileUrl(f.url, f.name)} download={f.name} className="btn btn-secondary btn-sm ms-auto"><Download size={13} aria-hidden />Download</a>}
      </div>
      {!item ? <TableEmpty title="Nothing kept for this recording" />
        : item.page ? item.page.body
        : !f ? <PaperWordsView text={text ?? ""} />
          : !f.url ? <TableEmpty title="This file was not kept" hint="Only its name was recorded." />
            : <FileView key={f.url} url={f.url} name={f.name} turn={f.turn} band={band} onTurn={onTurn && item ? (t) => onTurn(Number(item.key), t) : undefined} />}
    </>
  );
}

type Band = { top: number; bottom: number } | null;

function FileView({ url, name, turn, band, onTurn }: { url: string; name: string; turn?: number; band: Band; onTurn?: (turn: number) => void }) {
  const k = kindOf(name);
  if (k === "image") return <ImageView url={url} name={name} turn={turn} band={band} onTurn={onTurn} />;
  if (k === "pdf") return (
    <>
      <iframe src={namedFileUrl(url, name)} title={name} className="paper-frame" />
      <p className="mt-2 text-fine text-muted">A phone that does not show the PDF here opens it with Download.</p>
    </>
  );
  if (k === "sheet") return <SheetView url={url} />;
  return <TableEmpty title="This kind of file is not shown in the app" hint="Download it to open it." />;
}

const ZOOM_MAX = 6, ZOOM_STEP = 1.5;
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(1, z));

/** A photo fitted to the window; zoom in (the wheel, around the pointer, or the buttons; a click: fit ↔ 2×) to read it,
 *  drag or scroll to move, turn it when it was taken sideways: the turn is kept on the paper (`onTurn`, #930) so it opens
 *  upright next time. Its size is laid out turned (a CSS turn alone keeps the unturned box, so a corner could not be
 *  scrolled to). The browser already reads a photo's own EXIF orientation. */
function ImageView({ url, name, turn: turn0 = 0, band, onTurn }: { url: string; name: string; turn?: number; /** a row's band on the photo: zoomed onto and marked (#931) */ band: Band; onTurn?: (turn: number) => void }) {
  const [zoom, setZoom] = useState(1); // 1 = fit
  const [turn, setTurn] = useState(turn0);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const turned = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  // the point kept under the pointer (or the box's middle) while the zoom changes: where it sat, as a share of the photo
  const anchor = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { box.current?.scrollTo({ left: 0, top: 0 }); }, [turn]);
  const zoomAt = (next: number, x?: number, y?: number) => {
    const b = box.current?.getBoundingClientRect(), t = turned.current?.getBoundingClientRect();
    if (b && t && t.width && t.height) {
      const px = x ?? b.left + b.width / 2, py = y ?? b.top + b.height / 2;
      anchor.current = { x: px, y: py, fx: (px - t.left) / t.width, fy: (py - t.top) / t.height };
    }
    setZoom(clampZoom(next));
  };
  useLayoutEffect(() => {
    const a = anchor.current, el = box.current, t = turned.current?.getBoundingClientRect();
    anchor.current = null;
    if (!a || !el || !t) return;
    el.scrollLeft += t.left + a.fx * t.width - a.x;
    el.scrollTop += t.top + a.fy * t.height - a.y;
  }, [zoom]);
  // the wheel zooms around the pointer (a listener of its own: React's wheel handler cannot stop the page scrolling)
  const zoomRef = useRef(zoom);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      zoomAt(zoomRef.current * Math.exp(-dy * 0.0015), e.clientX, e.clientY);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const sideways = turn % 180 !== 0;
  // a row's band: the photo at 2× (when it is fitted), its band brought to the middle
  const bandKey = band ? `${band.top}|${band.bottom}` : "";
  const [zoomedFor, setZoomedFor] = useState("");
  if (bandKey && bandKey !== zoomedFor) { setZoomedFor(bandKey); if (zoom === 1) setZoom(2); }
  // the turned photo's size on screen: fitted to the box, then zoomed
  const size = nat && room ? (() => {
    const w = sideways ? nat.h : nat.w, h = sideways ? nat.w : nat.h;
    const scale = Math.min(room.w / w, room.h / h, 1) * zoom;
    return { w: w * scale, h: h * scale, imgW: nat.w * scale, imgH: nat.h * scale };
  })() : null;
  const showBand = !!band && turn === 0;
  useEffect(() => {
    const el = box.current;
    if (showBand && size && band && el) el.scrollTo({ left: Math.max(0, (size.w - el.clientWidth) / 2), top: Math.max(0, ((band.top + band.bottom) / 2) * size.h - el.clientHeight / 2), behavior: "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new band (or the photo's size once read), not each zoom
  }, [bandKey, size?.h === undefined]);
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
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) zoomAt(zoom > 1 ? 1 : 2, e.clientX, e.clientY); // a click: fit ↔ 2×, around the click
  };
  const turnRight = () => {
    const t = (turn + 90) % 360;
    setTurn(t);
    onTurn?.(t);
  };
  return (
    <>
      <div className="mb-2 flex items-center justify-center gap-1">
        <IconButton icon={Minus} label="Zoom out" disabled={zoom <= 1} onClick={() => zoomAt(zoom / ZOOM_STEP)} />
        <span className="tabnum text-fine text-muted w-12 text-center" aria-live="polite">{zoom <= 1 ? "Fit" : `${formatQty(Math.round(zoom * 100))}%`}</span>
        <IconButton icon={Plus} label="Zoom in" disabled={zoom >= ZOOM_MAX} onClick={() => zoomAt(zoom * ZOOM_STEP)} />
        <IconButton icon={Scan} label="Fit to the window" disabled={zoom <= 1} onClick={() => zoomAt(1)} />
        <IconButton icon={RotateCw} label={onTurn ? "Turn right (kept: it opens this way next time)" : "Turn right"} onClick={turnRight} />
      </div>
      <div ref={box} className={`paper-image ${zoom > 1 ? "zoomed" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => { drag.current = null; }}>
        <div ref={turned} className="paper-image-turned" style={size ? { width: size.w, height: size.h } : undefined}>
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
      <SheetGrid sheet={s} />
    </>
  );
}
