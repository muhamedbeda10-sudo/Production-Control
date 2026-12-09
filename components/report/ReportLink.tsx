"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// A number of the report that opens its block (Sources, Details, Pieces). Where the block has a popup (D202: a Sources
// block, an MO), a mouse resting on it shows the popup and a click opens the block; a finger's tap shows the popup at
// the bottom of the screen with a button to open the block.

const cache = new Map<string, string>();

export function ReportLink({ href, note, children }: { href: string; note: string | null; children: React.ReactNode }) {
  const router = useRouter();
  const [text, setText] = useState<string | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | "sheet" | null>(null);
  const timer = useRef<number | null>(null);
  const hovering = useRef(false); // the mouse is still on the number when its popup text arrives
  const ref = useRef<HTMLAnchorElement>(null);

  const load = async () => {
    if (!note) return "";
    if (cache.has(note)) return cache.get(note)!;
    try {
      const r = await fetch(note, { cache: "no-store" });
      if (!r.ok) return ""; // a failed read is tried again on the next hover
      const t = ((await r.json()) as { text?: string }).text ?? "";
      cache.set(note, t);
      return t;
    } catch { return ""; }
  };
  const close = () => { hovering.current = false; if (timer.current) window.clearTimeout(timer.current); setPos(null); };
  useEffect(() => {
    if (pos !== "sheet") return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pos]);

  if (!note) return <Link href={href} className="rp-link">{children}</Link>;
  return (
    <>
      <Link
        ref={ref}
        href={href}
        className="rp-link"
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse") return;
          hovering.current = true;
          timer.current = window.setTimeout(async () => {
            const t = await load();
            const b = ref.current?.getBoundingClientRect();
            if (!t || !b || !hovering.current) return;
            setText(t);
            const x = Math.min(b.left, window.innerWidth - 432), below = b.bottom + 6;
            setPos({ x: Math.max(12, x), y: below + 320 > window.innerHeight ? Math.max(12, b.top - 6 - 320) : below });
          }, 280);
        }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") close(); }}
        onClick={async (e) => {
          if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) return; // a mouse: open it
          e.preventDefault();
          const t = await load();
          if (!t) { router.push(href); return; }
          setText(t); setPos("sheet");
        }}
      >{children}</Link>
      {pos && text && createPortal(pos === "sheet" ? (
        <>
          <div className="fixed inset-0 bg-black/30" style={{ zIndex: 79 }} onClick={close} aria-hidden />
          <div className="rp-pop rp-pop-sheet" role="dialog" aria-label="What this number is made of">
            <div className="rp-pop-body">{text}</div>
            <div className="rp-pop-actions">
              <button type="button" className="btn btn-secondary" onClick={close}>Close</button>
              <button type="button" className="btn btn-primary" onClick={() => { close(); router.push(href); }}>Open the records</button>
            </div>
          </div>
        </>
      ) : (
        <div className="rp-pop" style={{ left: pos.x, top: pos.y }} role="tooltip">{text}</div>
      ), document.body)}
    </>
  );
}

/** Brings the block a link opened into view. */
export function ScrollToHit() {
  useEffect(() => {
    const el = document.getElementById("rp-hit");
    if (el) el.scrollIntoView({ block: "start", behavior: "instant" as ScrollBehavior });
  }, []);
  return null;
}
