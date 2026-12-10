"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, RotateCcw, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { Modal } from "@/components/Modal";
import { formatPercent } from "@/lib/domain/format";

// A photo opened inside the app, over whatever popup showed it: turned a
// quarter at a time, zoomed with the wheel (towards the pointer), the + / −
// buttons or two fingers, dragged about when zoomed, and stepped through when
// there are several. Keys: ← → the photos, R / Shift+R turn, + − zoom, 0 fit.

const MIN = 0.5;
const MAX = 8;
const clamp = (v: number) => Math.min(MAX, Math.max(MIN, v));

export function PhotoViewer({ urls, start = 0, onClose }: { urls: string[]; start?: number; onClose: () => void }) {
  const [at, setAt] = useState(start);
  const [rot, setRot] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  // turned a quarter, the photo's sides swap: it is scaled to still fit the frame
  const [fit, setFit] = useState(1);
  const [loaded, setLoaded] = useState(0);
  const quarter = Math.abs(Math.round(rot / 90)) % 2 === 1;
  useEffect(() => {
    const measure = () => {
      const s = stage.current, i = img.current;
      if (!s || !i || !i.offsetWidth || !i.offsetHeight) return setFit(1);
      setFit(quarter ? Math.min(s.clientWidth / i.offsetHeight, s.clientHeight / i.offsetWidth) : 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (stage.current) ro.observe(stage.current);
    return () => ro.disconnect();
  }, [quarter, at, loaded]);
  // the pointers down on the photo: one drags, two pinch
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);
  // a finger or the mouse is on the photo: it follows without easing
  const [dragging, setDragging] = useState(false);

  const reset = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const go = (d: number) => { setAt((i) => (i + d + urls.length) % urls.length); setRot(0); reset(); };
  const turn = (d: number) => setRot((r) => r + d);
  /** Zoom by `f`, keeping the point (cx, cy) — relative to the stage's centre — where it is. */
  const zoomBy = (f: number, cx = 0, cy = 0) => {
    setZoom((z) => {
      const nz = clamp(z * f);
      const k = nz / z;
      setPan((p) => (nz === 1 ? { x: 0, y: 0 } : { x: cx - (cx - p.x) * k, y: cy - (cy - p.y) * k }));
      return nz;
    });
  };

  // the wheel zooms the photo, never the page (a passive listener cannot stop the scroll)
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "ArrowRight" && urls.length > 1) go(1);
      else if (e.key === "ArrowLeft" && urls.length > 1) go(-1);
      else if (e.key === "r" || e.key === "R") turn(e.shiftKey ? -90 : 90);
      else if (e.key === "+" || e.key === "=") zoomBy(1.25);
      else if (e.key === "-") zoomBy(0.8);
      else if (e.key === "0") reset();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const down = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setDragging(true);
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  };
  const move = (e: React.PointerEvent) => {
    const was = pts.current.get(e.pointerId);
    if (!was) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2 && pinch.current) {
      const [a, b] = [...pts.current.values()];
      setZoom(clamp(pinch.current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.dist)));
    } else if (pts.current.size === 1) {
      setPan((p) => ({ x: p.x + e.clientX - was.x, y: p.y + e.clientY - was.y }));
    }
  };
  const up = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId);
    if (pts.current.size < 2) pinch.current = null;
    if (pts.current.size === 0) setDragging(false);
  };

  const tool = "icon-btn h-9 w-9";
  return (
    <Modal title={urls.length > 1 ? `Photo ${at + 1} of ${urls.length}` : "Photo"} onClose={onClose} width="max-w-[96vw]" tone="ai" focusField={false}>
      <div className="flex h-[78dvh] flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Photo tools">
          {urls.length > 1 && <button type="button" className={tool} onClick={() => go(-1)} title="Previous photo (←)" aria-label="Previous photo"><ChevronLeft size={18} aria-hidden /></button>}
          {urls.length > 1 && <button type="button" className={tool} onClick={() => go(1)} title="Next photo (→)" aria-label="Next photo"><ChevronRight size={18} aria-hidden /></button>}
          <button type="button" className={tool} onClick={() => turn(-90)} title="Turn left (Shift+R)" aria-label="Turn left"><RotateCcw size={18} aria-hidden /></button>
          <button type="button" className={tool} onClick={() => turn(90)} title="Turn right (R)" aria-label="Turn right"><RotateCw size={18} aria-hidden /></button>
          <button type="button" className={tool} onClick={() => zoomBy(0.8)} title="Zoom out (−)" aria-label="Zoom out"><ZoomOut size={18} aria-hidden /></button>
          <span className="w-12 text-center text-xs tabnum text-muted" aria-live="polite">{formatPercent(zoom)}</span>
          <button type="button" className={tool} onClick={() => zoomBy(1.25)} title="Zoom in (+)" aria-label="Zoom in"><ZoomIn size={18} aria-hidden /></button>
          <button type="button" className={tool} onClick={() => { reset(); setRot(0); }} title="Fit (0)" aria-label="Fit the photo"><Maximize2 size={18} aria-hidden /></button>
          <span className="ms-auto text-xs text-muted max-sm:hidden">Scroll to zoom · drag to move</span>
        </div>
        <div
          ref={stage}
          className="relative flex-1 touch-none select-none overflow-hidden rounded-lg border bg-surface-2"
          style={{ cursor: zoom > 1 ? "grab" : "default" }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onDoubleClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            if (zoom > 1) reset();
            else zoomBy(2.5, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={img}
            onLoad={() => setLoaded((n) => n + 1)}
            src={urls[at]}
            alt={`Photo ${at + 1}`}
            draggable={false}
            className="pointer-events-none absolute inset-0 m-auto max-h-full max-w-full object-contain"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom * fit}) rotate(${rot}deg)`, transition: dragging ? "none" : "transform 0.12s ease-out" }}
          />
        </div>
      </div>
    </Modal>
  );
}
