"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** The most the note runs wide, and how far it keeps from the window's edges (px). */
const MAX_W = 288;
const EDGE = 8;

/** A refusal under a table cell (a quantity the server would not record),
 *  drawn over the page rather than inside the table: a scrolling sheet clips
 *  anything that leaves its cells, so a note placed in the cell vanishes on
 *  the last rows or off to the side. It sits under its cell — above it near
 *  the window's foot — wraps a long reason, follows the sheet as it scrolls
 *  and hides while its cell is scrolled out of sight. Put it in the cell. */
export function CellAlert({ children }: { children: React.ReactNode }) {
  const ready = typeof document !== "undefined";
  const here = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const cell = (here.current?.closest("td, th") ?? here.current?.parentElement)?.getBoundingClientRect();
      if (!cell) return;
      // the sheet's visible window: a cell scrolled behind its edge takes its note with it
      const frame = here.current?.closest(".overflow-auto, .overflow-x-auto, .erp-scroll")?.getBoundingClientRect();
      const seen = !frame || (cell.bottom > frame.top && cell.top < frame.bottom && cell.right > frame.left && cell.left < frame.right);
      if (!seen) { setPos(null); return; }
      const w = Math.min(MAX_W, box.current?.offsetWidth ?? MAX_W);
      const h = box.current?.offsetHeight ?? 0;
      const left = Math.max(EDGE, Math.min(cell.left + cell.width / 2 - w / 2, window.innerWidth - w - EDGE));
      const below = cell.bottom + 4;
      const top = below + h > window.innerHeight - EDGE && cell.top - h - 4 > EDGE ? cell.top - h - 4 : below;
      setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
    };
    place();
    // a second pass once the note has its size
    const frame = requestAnimationFrame(place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
  }, [children]);

  return (
    <>
      <span ref={here} hidden />
      {ready && createPortal(
        <div ref={box} role="alert" className="cell-alert no-print" style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden", left: 0, top: 0 }}>
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
