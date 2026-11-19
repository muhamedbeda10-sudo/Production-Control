"use client";

// A quantity a plan import brought and held back for the planner: the ⚠ on
// the order's row, the choice that floats from it, and the line above the
// table (components/MasterTrackerTable.tsx).

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle } from "lucide-react";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import { decidePlanQty } from "@/app/orders/actions";
import { trapTab } from "@/components/Modal";

/** ⚠ on an order whose qty a plan import held back: the old figure stays in
 *  the plan until the planner uses the sheet's or keeps his own. */
export function PendingQty({ r, canDecide }: { r: MasterTrackerRow; canDecide: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  const btn = useRef<HTMLButtonElement>(null);
  const p = r.pendingQty!;
  const title = `${p.month ?? "A plan import"} says ${p.to} — the registry keeps ${r.required} until you choose`;
  const close = useCallback(() => { setOpen(false); setErr(""); }, []);
  const decide = (decision: "use" | "keep") => {
    const fd = new FormData();
    fd.set("mos", r.mo);
    fd.set("decision", decision);
    setErr("");
    start(async () => {
      const res = await decidePlanQty(fd);
      if (!res.ok) { setErr(res.error ?? "Could not save."); return; }
      setOpen(false);
    });
  };
  const pill = <><AlertTriangle size={11} aria-hidden /> Qty {r.required} → {p.to}?</>;
  if (!canDecide) return <span className="pill pill-warn ml-1 cursor-help" title={title}>{pill}</span>;
  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        className="print-as-text pill pill-warn ml-1 cursor-pointer hover:ring-2 hover:ring-brand/60 transition-shadow"
        title={`${title} — click to choose`}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        {pill}
      </button>
      {open && (
        <PendingQtyPop anchor={btn} label={`Quantity of ${r.mo}`} onClose={close}>
          <span className="text-xs">
            <b>{p.month ?? "The new plan"}</b> has <b className="text-warn-fg">{p.to}</b>; the registry has <b>{r.required}</b>.
          </span>
          <span className="flex gap-1.5">
            <button type="button" className="btn btn-sm btn-primary" disabled={pending} onClick={() => decide("use")}>Use {p.to}</button>
            <button type="button" className="btn btn-sm btn-secondary" disabled={pending} onClick={() => decide("keep")}>Keep {r.required}</button>
          </span>
          {err && <span role="alert" className="text-xs font-semibold text-bad-fg">{err}</span>}
        </PendingQtyPop>
      )}
    </>
  );
}

const POP_W = 240;
const POP_EDGE = 8;
/** The choice floats on the page, not in the cell: the MO cell is a sticky
 *  column inside the table's scroll box, so a popover kept in it was clipped
 *  by the box and painted over by the next row's sticky cell. */
function PendingQtyPop({ anchor, label, onClose, children }: { anchor: RefObject<HTMLElement | null>; label: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // under the ⚠, kept on screen — a row near the bottom opens upward; run on
  // each new content so an error line that grows the box keeps it clear of the ⚠
  useLayoutEffect(() => {
    const a = anchor.current?.getBoundingClientRect();
    const h = box.current?.getBoundingClientRect().height ?? 0;
    if (!a) return;
    const left = Math.max(POP_EDGE, Math.min(a.left, window.innerWidth - POP_W - POP_EDGE));
    const below = a.bottom + 4;
    const top = below + h > window.innerHeight - POP_EDGE && a.top - h - 4 > POP_EDGE ? a.top - h - 4 : Math.max(POP_EDGE, Math.min(below, window.innerHeight - h - POP_EDGE));
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [anchor, children]);

  useEffect(() => { box.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    const openedAt = Date.now();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); onClose(); anchor.current?.focus({ preventScroll: true }); }
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (box.current && !box.current.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    // the box follows its ⚠ no further than the scroll that opened it
    const onScroll = (e: Event) => { if (Date.now() - openedAt > 300 && !(e.target instanceof Node && box.current?.contains(e.target))) onClose(); };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose, anchor]);

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      className="menu-panel animate-[drawerfade_0.14s_ease-out] fixed z-[100] flex flex-col gap-1.5 rounded-lg border bg-surface p-2.5 text-foreground shadow-lg font-normal no-print"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width: POP_W }}
      onKeyDown={(e) => trapTab(e.nativeEvent, box.current)}
      // a portal still bubbles through React: keep the row's menu out of it
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** One line above the table while any order has a held qty. */
export function PendingQtyBanner({ rows }: { rows: MasterTrackerRow[] }) {
  const waiting = rows.filter((r) => r.pendingQty);
  if (waiting.length === 0) return null;
  return (
    <div className="no-print mb-2 rounded-lg border border-warn-fg/40 bg-warn-bg px-3 py-2 text-sm text-warn-fg">
      <b><AlertTriangle size={13} className="inline -mt-0.5 me-1" aria-hidden />{waiting.length} order{waiting.length === 1 ? "" : "s"}</b>: the new plan brought a different quantity — the old one stays until you choose. Click the <AlertTriangle size={13} className="inline -mt-0.5" role="img" aria-label="warning" /> on the MO:{" "}
      <span className="font-semibold">{waiting.slice(0, 6).map((r) => `${r.mo} (${r.required}→${r.pendingQty!.to})`).join(" · ")}{waiting.length > 6 ? " …" : ""}</span>
    </div>
  );
}
