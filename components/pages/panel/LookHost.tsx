"use client";

import { useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useHadi, useStored } from "hadi-ui";

const USUAL = 760, LEAST = 420, STEP = 40;

/** The room of the side panel at the end of the page (ADR 0145), whole screen on a phone; its edge is pulled or moved
 *  with the arrows, and how wide the person made it is kept on their account. Its look is in pages.css. */
export function LookHost({ children }: { children: ReactNode }) {
  const [kept, keep] = useStored<number | null>("panel.look", null), [pulled, setPulled] = useState<number | null>(null), wide = pulled ?? (typeof kept === "number" && kept >= LEAST ? kept : USUAL), { dir } = useHadi();
  useEffect(() => { const root = document.documentElement; root.style.setProperty("--thing-wide", `${wide}px`); return () => { root.style.removeProperty("--thing-wide"); }; }, [wide]);
  const at = (e: PointerEvent<HTMLElement>) => { const box = e.currentTarget.parentElement!.getBoundingClientRect(); return Math.round(Math.max(LEAST, dir === "rtl" ? e.clientX - box.left : box.right - e.clientX)); };
  const done = () => { if (pulled !== null) { keep(pulled); setPulled(null); } };
  const keys = (e: KeyboardEvent) => { const by = e.key === "ArrowLeft" ? STEP : e.key === "ArrowRight" ? -STEP : 0; if (!by) return; e.preventDefault(); keep(Math.max(LEAST, wide + (dir === "rtl" ? -by : by))); };
  return (
    <div className="thing-host">
      <div className="thing-edge" role="separator" aria-orientation="vertical" aria-label="Width of the panel" aria-valuenow={wide} aria-valuemin={LEAST} tabIndex={0} title="Pull to make it wider. A double press gives its usual width."
        onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setPulled(wide); }} onPointerMove={(e) => { if (pulled !== null) setPulled(at(e)); }}
        onPointerUp={done} onPointerCancel={() => setPulled(null)} onDoubleClick={() => keep(null)} onKeyDown={keys} />
      {children}
    </div>
  );
}
