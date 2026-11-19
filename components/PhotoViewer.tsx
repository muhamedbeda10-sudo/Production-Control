"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, ExternalLink, Image as ImageIcon, ImageOff, Loader2, Maximize2, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";
import { trapTab } from "@/components/Modal";

// A photo opened in a popup over the page, the way a phone shows one: fitted
// to the screen, zoomed with the buttons, the wheel, a pinch or a double
// click, dragged about once zoomed, turned a quarter at a time (a sheet shot
// sideways reads upright), and — with more than one — stepped through with
// the arrows. Escape, ✕ or a click on the dark closes it; the photo's own
// tab and a download stay one click away.

export type Photo = { src: string; name: string };

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 10;
const STEP = 1.4;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

type View = { zoom: number; x: number; y: number; turn: number };
const FIT: View = { zoom: 1, x: 0, y: 0, turn: 0 };

/** A thumbnail that opens `photos` in the viewer at `index` — the button
 *  wraps whatever thumbnail the screen draws. */
export function PhotoButton({ photos, index = 0, className = "block", children }: { photos: Photo[]; index?: number; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const photo = photos[index];
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${className} cursor-zoom-in`} title={`${photo.name} — view`} aria-label={`View ${photo.name}`}>
        {children}
      </button>
      {open && <PhotoViewer photos={photos} start={index} onClose={() => setOpen(false)} />}
    </>
  );
}

export function PhotoViewer({ photos, start = 0, onClose }: { photos: Photo[]; start?: number; onClose: () => void }) {
  const [at, setAt] = useState(() => Math.min(Math.max(start, 0), photos.length - 1));
  const [view, setView] = useState<View>(FIT);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [stage, setStage] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  const photo = photos[at];
  const many = photos.length > 1;

  const go = useCallback((d: number) => {
    if (photos.length < 2) return;
    setAt((i) => (i + d + photos.length) % photos.length);
    setView(FIT);
    setNatural(null);
    setFailed(false);
  }, [photos.length]);

  // the stage's size, for the fitted scale — followed as the window resizes
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStage({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the scale at which the (turned) photo just fits the stage, never blown up past its own size
  const sideways = view.turn % 2 === 1;
  const fit = natural && stage.w > 0
    ? Math.min(1, stage.w / (sideways ? natural.h : natural.w), stage.h / (sideways ? natural.w : natural.h))
    : 1;
  const scale = fit * view.zoom;

  /** Zoom to `zoom`, keeping the point `p` (from the stage's centre) where it is. */
  const zoomTo = useCallback((next: (z: number) => number, p = { x: 0, y: 0 }) => {
    setView((v) => {
      const zoom = clampZoom(next(v.zoom));
      if (zoom <= 1) return { ...v, zoom, x: 0, y: 0 };
      const k = zoom / v.zoom;
      return { ...v, zoom, x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k };
    });
  }, []);
  const fromCentre = (clientX: number, clientY: number) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: clientX - r.left - r.width / 2, y: clientY - r.top - r.height / 2 };
  };
  const zoomIn = () => zoomTo((z) => z * STEP);
  const zoomOut = () => zoomTo((z) => z / STEP);
  const reset = () => setView((v) => ({ ...FIT, turn: v.turn }));
  const actual = () => zoomTo(() => (fit > 0 ? 1 / fit : 1));
  const turn = () => setView((v) => ({ ...v, turn: (v.turn + 1) % 4, x: 0, y: 0, zoom: 1 }));

  // keys, the page behind held still, focus in and back out — as the Modal does
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.focus();
    // the Escape is the viewer's: handled before the window under it (the
    // assistant's, the inbox's) reads it, so only the viewer closes
    const claim = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") ev.preventDefault();
    };
    window.addEventListener("keydown", claim, true);
    return () => {
      window.removeEventListener("keydown", claim, true);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  const onKeyDown = (ev: React.KeyboardEvent) => {
    trapTab(ev.nativeEvent, box.current);
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const act: Record<string, () => void> = {
      Escape: () => closeRef.current(),
      "+": zoomIn,
      "=": zoomIn,
      "-": zoomOut,
      "0": reset,
      "1": actual,
      r: turn,
      R: turn,
      ArrowLeft: () => go(-1),
      ArrowRight: () => go(1),
    };
    const f = act[ev.key];
    if (f) {
      ev.preventDefault();
      f();
    }
  };

  // the wheel zooms (a wheel on a photo viewer has nothing to scroll); the
  // listener is a passive-free one so it may stop the page from scrolling
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      const p = { x: ev.clientX - r.left - r.width / 2, y: ev.clientY - r.top - r.height / 2 };
      const k = Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.0015));
      zoomTo((z) => z * k, p);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomTo]);

  // one finger or the mouse drags a zoomed photo; two fingers pinch
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number } | null>(null);
  const moved = useRef(false);
  const onPointerDown = (ev: React.PointerEvent) => {
    // the arrows over the photo are buttons: a press on one is theirs, not a
    // drag (the capture below would hand their click to the stage)
    if (ev.button !== 0 || (ev.target as HTMLElement).closest("button")) return;
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    pointers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    moved.current = false;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  };
  const onPointerMove = (ev: React.PointerEvent) => {
    const last = pointers.current.get(ev.pointerId);
    if (!last) return;
    const now = { x: ev.clientX, y: ev.clientY };
    pointers.current.set(ev.pointerId, now);
    if (Math.abs(now.x - last.x) + Math.abs(now.y - last.y) > 0) moved.current = true;
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.dist > 0) {
        const k = dist / pinch.current.dist;
        zoomTo((z) => z * k, fromCentre((a.x + b.x) / 2, (a.y + b.y) / 2));
      }
      pinch.current.dist = dist;
      return;
    }
    if (pointers.current.size === 1) {
      setView((v) => (v.zoom > 1 ? { ...v, x: v.x + now.x - last.x, y: v.y + now.y - last.y } : v));
    }
  };
  const onPointerUp = (ev: React.PointerEvent) => {
    pointers.current.delete(ev.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };
  // a click on the dark around the photo (not the end of a drag) closes it
  const onStageClick = (ev: React.MouseEvent) => {
    if (ev.target !== ev.currentTarget || moved.current) return;
    const r = imgRef.current?.getBoundingClientRect();
    const onPhoto = r && ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    if (!onPhoto) onClose();
  };
  const onDoubleClick = (ev: React.MouseEvent) => {
    const p = fromCentre(ev.clientX, ev.clientY);
    if (view.zoom > 1) reset();
    else zoomTo(() => 2.5, p);
  };

  const percent = Math.round(scale * 100);

  return createPortal(
    <div
      ref={box}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="photo-viewer fixed inset-0 z-[70] flex flex-col outline-none no-print"
      role="dialog"
      aria-modal="true"
      aria-label={`Photo: ${photo.name}`}
    >
      <div className="photo-viewer-bar flex flex-wrap items-center gap-2 px-3 py-2 sm:px-4">
        <span className="photo-viewer-icon max-sm:hidden" aria-hidden><ImageIcon size={18} /></span>
        <span className="photo-viewer-title min-w-0 basis-full sm:basis-0 flex-1 truncate px-1" dir="auto" title={photo.name}>
          {photo.name}
          {many && <span className="photo-viewer-dim tabnum"> · {at + 1} / {photos.length}</span>}
        </span>
        <div className="ms-auto flex items-center gap-0.5" role="toolbar" aria-label="Photo controls">
          <button type="button" className="photo-viewer-btn" onClick={zoomOut} disabled={failed || view.zoom <= MIN_ZOOM} aria-label="Zoom out" title="Zoom out (−)"><ZoomOut size={18} /></button>
          <button type="button" className="photo-viewer-btn photo-viewer-pct tabnum" onClick={actual} disabled={failed} aria-label={`Zoom ${percent}% — show actual size`} title="Actual size (1)">{percent}%</button>
          <button type="button" className="photo-viewer-btn" onClick={zoomIn} disabled={failed || view.zoom >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in (+)"><ZoomIn size={18} /></button>
          <button type="button" className="photo-viewer-btn" onClick={reset} disabled={failed} aria-label="Fit to screen" title="Fit to screen (0)"><Maximize2 size={17} /></button>
          <button type="button" className="photo-viewer-btn" onClick={turn} disabled={failed} aria-label="Rotate" title="Rotate (R)"><RotateCw size={17} /></button>
          <span className="photo-viewer-sep" aria-hidden />
          <a className="photo-viewer-btn" href={photo.src} download={photo.name} aria-label="Download" title="Download"><Download size={17} /></a>
          <a className="photo-viewer-btn" href={photo.src} target="_blank" rel="noopener noreferrer" aria-label="Open in a new tab" title="Open in a new tab"><ExternalLink size={17} /></a>
          <button type="button" className="photo-viewer-btn" onClick={onClose} aria-label="Close" title="Close (Esc)"><X size={19} /></button>
        </div>
      </div>

      <div
        ref={stageRef}
        className={`relative flex-1 overflow-hidden touch-none select-none ${view.zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={onStageClick}
        onDoubleClick={onDoubleClick}
      >
        {!failed && (
          // eslint-disable-next-line @next/next/no-img-element -- a private upload behind the session, size known only once loaded
          <img
            key={photo.src}
            ref={imgRef}
            src={photo.src}
            alt={photo.name}
            draggable={false}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            onError={() => setFailed(true)}
            className={`photo-viewer-img pointer-events-none absolute left-1/2 top-1/2 max-w-none ${natural ? "" : "invisible"}`}
            style={{ transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) rotate(${view.turn * 90}deg) scale(${scale})` }}
          />
        )}
        {!natural && !failed && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center" role="status">
            <Loader2 size={28} className="animate-spin photo-viewer-dim" aria-label="Loading the photo" />
          </div>
        )}
        {failed && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center px-14" role="alert">
            <div className="grid justify-items-center gap-2">
              <ImageOff size={32} className="photo-viewer-dim" aria-hidden />
              <p className="text-sm">This photo couldn&apos;t be loaded — it may no longer be kept.</p>
            </div>
          </div>
        )}
        {many && (
          <>
            <button type="button" className="photo-viewer-btn photo-viewer-nav left-2" onClick={() => go(-1)} aria-label="Previous photo" title="Previous (←)"><ChevronLeft size={24} /></button>
            <button type="button" className="photo-viewer-btn photo-viewer-nav right-2" onClick={() => go(1)} aria-label="Next photo" title="Next (→)"><ChevronRight size={24} /></button>
          </>
        )}
      </div>
      <p className="photo-viewer-dim hidden sm:block text-center text-xs py-1">Scroll or pinch to zoom · drag to move · double-click to zoom in or fit</p>
    </div>,
    document.body,
  );
}
