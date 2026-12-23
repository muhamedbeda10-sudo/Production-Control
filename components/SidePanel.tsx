"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { IconButton } from "@/components/primitives";
import { popupOpen } from "@/components/Modal";
import { FILL_BESIDE } from "@/components/TableFill";

// The details of one row, beside the list (docs/design-system.md 6): an order's parts, a row's history. The panel is
// drawn into the page's own second column (#side-panel, app/(now)/layout.tsx), so the list keeps its place and stays usable;
// under 900 px it takes the page and Close gives the page back where it was. One at a time: another one closes the one
// open. For reading and small fixes; a form is a Modal, a decision that cannot be undone a useConfirm.

export const SIDE_PANEL_ID = "side-panel";
/** Closes the panel that is open. */
let openOne: (() => void) | null = null;

export function SidePanel({ title, sub, onClose, wide = false, children }: {
  title: ReactNode;
  sub?: ReactNode;
  onClose: () => void;
  /** A table in it: the wider of the two widths. */
  wide?: boolean;
  children: ReactNode;
}) {
  const titleId = useId();
  const head = useRef<HTMLDivElement>(null);
  // opened by a press, never on the first draw, so the page and its column are there
  const [slot] = useState(() => document.getElementById(SIDE_PANEL_ID));
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  useEffect(() => {
    const mine = () => close.current();
    openOne?.();
    openOne = mine;
    const before = document.activeElement as HTMLElement | null;
    const top = window.scrollY;
    head.current?.focus({ preventScroll: window.innerWidth >= 900 });
    const onKey = (e: KeyboardEvent) => {
      // a dialog, a menu or a field being typed in takes its own Escape first
      if (e.key !== "Escape" || e.defaultPrevented || popupOpen() || document.querySelector(".dt-menu")) return;
      mine();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (openOne === mine) openOne = null;
      requestAnimationFrame(() => {
        if (window.innerWidth < 900) window.scrollTo(0, top);
        if (before?.isConnected) before.focus({ preventScroll: true });
      });
    };
  }, []);

  if (!slot) return null;
  return createPortal(
    <aside className={`side-panel ${wide ? "side-panel-wide" : ""} no-print`} aria-labelledby={titleId} {...{ [FILL_BESIDE]: "" }}>
      <div className="side-panel-head" ref={head} tabIndex={-1}>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="side-panel-title">{title}</h2>
          {sub && <p className="side-panel-sub">{sub}</p>}
        </div>
        <IconButton icon={X} label="Close the details" onClick={onClose} />
      </div>
      <div className="side-panel-body">{children}</div>
    </aside>,
    slot,
  );
}
