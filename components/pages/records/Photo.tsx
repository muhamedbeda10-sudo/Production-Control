"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Download, Minus, Plus, RotateCw, Scan } from "lucide-react";
import { Empty, Failed, IconButton, Link, Loading, Segmented } from "hadi-ui";
import { paperKindOf } from "@/components/PaperIcon";
import { turnPaper } from "@/app/records/actions";
import { namedFileUrl } from "@/lib/domain/download";
import { formatDateTime, formatFigure } from "@/lib/domain/format";
import { paperWordsOf } from "@/lib/domain/paperWords";
import type { PaperPreview } from "@/lib/server/paperPreview";
import type { RecordedFile } from "@/lib/server/tracking";

// A recording's kept files beside its rows (#895, #930, #931) on the new pages: a photo to zoom, move and turn with the
// asked row's band marked, a PDF in its frame, a sheet as a table, and the words the rows were read from.

/** One recording: its files, its words, who recorded it and when, and how many rows of each kind it holds. */
export interface PhotoSet { files: readonly RecordedFile[]; text?: string | null; by?: string | null; at?: string | null; holds?: string }
/** A row's place on the photo: the file and the band it was written on (0 the top, 1 the foot). */
export type Band = { file: number; top: number; bottom: number } | null;

export const photoBy = (p: PhotoSet) => [p.by, p.at && formatDateTime(p.at), p.holds].filter(Boolean).join(", ");
/** A file's name in a few words: without its day, its shift and its ending. */
export const photoShort = (name: string | undefined) => (name ?? "").replace(/\.[a-z0-9]+$/i, "").replace(/^\d{4}-\d{2}-\d{2}[ _-]*/, "").replace(/[ _-]*(day|night)\b/gi, "").replace(/[ _-]+(0[1-9]|[12]\d|3[01])-(0[1-9]|1[0-2])(-\d{2,4})?$/, "").replace(/_/g, " ").trim();

export function Photo({ recording, set, band, keepTurn, take }: { recording: number; set: PhotoSet; band?: Band; /** may keep a photo's turn, so it opens upright next time */ keepTurn: boolean; /** the ways out of the place it is opened in, where its own Download stands otherwise */ take?: React.ReactNode }) {
  const items = [...set.files.map((f, i) => ({ value: String(i), label: photoShort(f.name) || f.name })), ...(set.text?.trim() ? [{ value: "words", label: "Words" }] : [])];
  const [at, setAt] = useState(band ? String(band.file) : items[0]?.value ?? "words"), [was, setWas] = useState(band?.file);
  if (band && band.file !== was) { setWas(band.file); setAt(String(band.file)); }
  const [turns, setTurns] = useState<Record<string, number>>({});
  const file = at === "words" ? null : set.files[Number(at)];
  if (!items.length) return <Empty title="Nothing is kept of this paper">It was typed, or came with the planning sheet.</Empty>;
  const turn = (t: number) => {
    setTurns((x) => ({ ...x, [at]: t }));
    // kept on the paper, so it opens upright on every page; a refusal keeps the turn on this visit only
    if (keepTurn && file) void turnPaper({ recording, index: Number(at), name: file.name, turn: t as 0 | 90 | 180 | 270 }).catch(() => undefined);
  };
  return (
    <div className="new-photo">
      {items.length > 1 && <Segmented label="What is kept of this paper" value={at} onChange={setAt} options={items} />}
      {!file ? <Words text={set.text ?? ""} /> : !file.url ? <Empty title="This file was not kept">Only its name was recorded: {file.name}.</Empty>
        : <FileView key={file.url} url={file.url} name={file.name} turn={turns[at] ?? file.turn ?? 0} band={band && String(band.file) === at ? band : null} onTurn={turn} take={take} />}
    </div>
  );
}

function FileView({ url, name, turn, band, onTurn, take }: { url: string; name: string; turn: number; band: Band; onTurn: (turn: number) => void; take?: React.ReactNode }) {
  const kind = paperKindOf(name), save = take ?? <a className="hd-btn hd-btn-quiet hd-btn-icon" href={namedFileUrl(url, name)} download={name} aria-label={`Download ${name}`}><Download size={16} aria-hidden /></a>;
  if (kind === "image") return <Picture url={url} name={name} turn={turn} band={band} onTurn={onTurn} save={save} />;
  if (kind === "pdf") return <><div className="new-photo-bar">{save}</div><iframe src={namedFileUrl(url, name)} title={name} className="new-photo-frame" /></>;
  if (kind === "sheet") return <><div className="new-photo-bar">{save}</div><Sheet url={url} /></>;
  return <Empty title="This kind of file does not open here" action={<Link href={namedFileUrl(url, name)}>Download it</Link>}>{name}</Empty>;
}

const ZOOM_MAX = 6, ZOOM_STEP = 1.5;
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(1, z));

/** A photo as wide as its place: the wheel zooms around the pointer, a press goes between fit and 2 times, a drag moves
 *  it. Its size is laid out turned, so every corner can be scrolled to. */
function Picture({ url, name, turn, band, onTurn, save }: { url: string; name: string; turn: number; band: Band; onTurn: (turn: number) => void; save: React.ReactNode }) {
  const [zoom, setZoom] = useState(1), [own, setOwn] = useState<{ w: number; h: number } | null>(null), [room, setRoom] = useState(0), [lost, setLost] = useState(false);
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  // the point kept under the pointer while the zoom changes, as a share of the photo
  const anchor = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null), zoomNow = useRef(zoom);
  useEffect(() => { zoomNow.current = zoom; }, [zoom]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const zoomAt = (next: number, x?: number, y?: number) => {
    const b = box.current?.getBoundingClientRect(), t = inner.current?.getBoundingClientRect();
    if (b && t && t.width && t.height) {
      const px = x ?? b.left + b.width / 2, py = y ?? b.top + b.height / 2;
      anchor.current = { x: px, y: py, fx: (px - t.left) / t.width, fy: (py - t.top) / t.height };
    }
    setZoom(clampZoom(next));
  };
  useLayoutEffect(() => {
    const a = anchor.current, el = box.current, t = inner.current?.getBoundingClientRect();
    anchor.current = null;
    if (!a || !el || !t) return;
    el.scrollLeft += t.left + a.fx * t.width - a.x;
    el.scrollTop += t.top + a.fy * t.height - a.y;
  }, [zoom]);
  // a listener of its own: React's wheel handler cannot stop the page from scrolling
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoomAt(zoomNow.current * Math.exp(-(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * 0.0015), e.clientX, e.clientY); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const bandKey = band ? `${band.top}|${band.bottom}` : "", [zoomedFor, setZoomedFor] = useState("");
  if (bandKey && bandKey !== zoomedFor) { setZoomedFor(bandKey); if (zoom === 1) setZoom(2); }
  const side = turn % 180 !== 0;
  const size = own && room ? (() => { const w = side ? own.h : own.w, h = side ? own.w : own.h, k = (room / w) * zoom; return { w: w * k, h: h * k, iw: own.w * k, ih: own.h * k }; })() : null;
  useEffect(() => {
    const el = box.current;
    if (band && size && el) el.scrollTo({ left: Math.max(0, (size.w - el.clientWidth) / 2), top: Math.max(0, ((band.top + band.bottom) / 2) * size.h - el.clientHeight / 2) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new row's band, or the photo's size once read: not each zoom
  }, [bandKey, size === null]);
  const down = (e: ReactPointerEvent<HTMLDivElement>) => { if (e.pointerType === "mouse" && box.current && e.target instanceof HTMLImageElement) drag.current = { x: e.clientX, y: e.clientY, left: box.current.scrollLeft, top: box.current.scrollTop, moved: false }; };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current, el = box.current;
    if (!d || !el) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 4) d.moved = true;
    el.scrollLeft = d.left - (e.clientX - d.x); el.scrollTop = d.top - (e.clientY - d.y);
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => { const d = drag.current; drag.current = null; if (d && !d.moved) zoomAt(zoom > 1 ? 1 : 2, e.clientX, e.clientY); };
  if (lost) return <Failed title="The photo did not open" onRetry={() => setLost(false)}>Its rows are kept. Try again.</Failed>;
  return (
    <>
      <div className="new-photo-bar">
        <IconButton label="Zoom out" icon={<Minus size={16} aria-hidden />} disabled={zoom <= 1} onClick={() => zoomAt(zoom / ZOOM_STEP)} />
        <span className="hd-muted" aria-live="polite">{zoom <= 1 ? "Fit" : `${formatFigure(Math.round(zoom * 100))}%`}</span>
        <IconButton label="Zoom in" icon={<Plus size={16} aria-hidden />} disabled={zoom >= ZOOM_MAX} onClick={() => zoomAt(zoom * ZOOM_STEP)} />
        <IconButton label="Fit" icon={<Scan size={16} aria-hidden />} disabled={zoom <= 1} onClick={() => zoomAt(1)} />
        <IconButton label="Turn the photo" icon={<RotateCw size={16} aria-hidden />} onClick={() => { box.current?.scrollTo({ left: 0, top: 0 }); onTurn((turn + 90) % 360); }} />
        {save}
      </div>
      <div ref={box} className="new-photo-box" data-zoomed={zoom > 1 || undefined} tabIndex={0} role="region" aria-label={name} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={() => { drag.current = null; }}>
        <div ref={inner} className="new-photo-turned" style={size ? { width: size.w, height: size.h } : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a kept paper behind the app's own check, not an optimised asset */}
          <img src={url} alt={name} draggable={false} onError={() => setLost(true)} onLoad={(e) => setOwn({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={size ? { width: size.iw, height: size.ih, transform: `translate(-50%, -50%) rotate(${turn}deg)` } : { visibility: "hidden" }} />
          {band && size && <div className="new-photo-band" style={{ top: `${band.top * 100}%`, height: `${(band.bottom - band.top) * 100}%` }} aria-hidden />}
        </div>
      </div>
    </>
  );
}

/** A sheet paper as the server read it (lib/server/paperPreview.ts), sheet by sheet. */
function Sheet({ url }: { url: string }) {
  const [data, setData] = useState<PaperPreview | null>(null), [at, setAt] = useState("0");
  useEffect(() => {
    let live = true;
    void fetch(`${url}/preview`).then((r) => r.json() as Promise<PaperPreview>).catch(() => ({ error: "Download it to open it." })).then((d) => { if (live) setData(d); });
    return () => { live = false; };
  }, [url]);
  if (!data) return <Loading />;
  if ("error" in data) return <Empty title="The sheet does not open here">{data.error}</Empty>;
  const s = data.sheets[Number(at)] ?? data.sheets[0];
  if (!s?.rows.length) return <Empty title="This sheet is empty" />;
  return (
    <>
      {data.sheets.length > 1 && <Segmented label="Sheets" value={at} onChange={setAt} options={data.sheets.map((x, i) => ({ value: String(i), label: x.name }))} />}
      <div className="new-sheet new-scroll"><table><tbody>{s.rows.map((row, r) => <tr key={r}><th scope="row">{r + 1}</th>{row.map((v, c) => <td key={c}>{v}</td>)}</tr>)}</tbody></table></div>
      {s.moreRows + s.moreCols > 0 && <p className="hd-muted">Only its first part is shown: download it for the rest.</p>}
    </>
  );
}

/** The words the rows were read from, one line a change. */
function Words({ text }: { text: string }) {
  const w = paperWordsOf(text);
  if (!w.head && w.items.length <= 1) return <p className="new-words" dir="auto">{text}</p>;
  return (
    <div className="new-words">
      {w.head && <p dir="auto"><b>{w.head}</b></p>}
      <ol>{w.items.map((item, i) => <li key={i} dir="auto">{item.map((p, j) => (p.kind === "from" ? <s key={j}>{p.text}</s> : p.kind === "to" ? <b key={j}>{p.text}</b> : p.kind === "quote" ? <q key={j}>{p.text}</q> : <span key={j}>{p.text}</span>))}</li>)}</ol>
    </div>
  );
}
