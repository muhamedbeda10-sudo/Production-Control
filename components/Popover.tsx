"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { popupOpen, useLayer } from "@/components/Modal";

// The one way a small panel opens off a button (a menu, "More filters", a
// period picker): it closes on a press outside it or on Escape, and Escape
// gives the focus back to the button that opened it. A popup that covers the
// screen is a Modal instead.

/** Closes an open panel on a press outside `root` or on Escape; Escape (only)
 *  puts the focus back on `returnTo`, since a press outside already moved it.
 *  `mousedown`, not `pointerdown`: a finger that scrolls the page leaves the
 *  panel open, a tap still closes it. An Escape meant for a popup opened over
 *  the panel is the popup's. */
export function useDismiss(open: boolean, root: RefObject<HTMLElement | null>, close: () => void, returnTo?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      // a popup over the panel takes it; a panel inside a popup still closes first
      if (e.key !== "Escape" || (popupOpen() && !root.current?.closest('[role="dialog"]'))) return;
      close();
      returnTo?.current?.focus();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open, root, close, returnTo]);
}

/** A panel's open state with its dismiss rules. `hover` also opens it while a
 *  mouse rests on it (a touch still opens it by a tap), and closes it
 *  `closeDelay` ms after the mouse leaves. Spread `rootProps` on the element
 *  holding both the button and the panel, `triggerProps` on the button. */
export function usePopover<R extends HTMLElement = HTMLDivElement>({ hover = false, closeDelay = 200 }: { hover?: boolean; closeDelay?: number } = {}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<R>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hold = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, rootRef, close, triggerRef);
  useEffect(() => hold, []);
  const mouse = (e: ReactPointerEvent) => e.pointerType === "mouse";
  return {
    open,
    setOpen,
    close,
    rootProps: {
      ref: rootRef,
      ...(hover && {
        onPointerEnter: (e: ReactPointerEvent) => { if (mouse(e)) { hold(); setOpen(true); } },
        onPointerLeave: (e: ReactPointerEvent) => { if (mouse(e)) { hold(); timer.current = setTimeout(close, closeDelay); } },
      }),
    },
    triggerProps: {
      ref: triggerRef,
      type: "button" as const,
      "aria-expanded": open,
      onClick: () => setOpen((v) => !v),
    },
  };
}

/** A button with its panel under it. `trigger` draws the button from the
 *  props it is handed (and whether the panel is open); `children` is the
 *  panel, given `close` for an item that finishes the job. */
type TriggerProps = ReturnType<typeof usePopover>["triggerProps"] & { "aria-haspopup"?: "menu" | "dialog" };

export function Popover({ trigger, children, hover, className = "relative", panelClassName = "", role = "dialog", label }: {
  trigger: (props: TriggerProps, open: boolean) => ReactNode;
  children: (close: () => void) => ReactNode;
  hover?: boolean;
  className?: string;
  panelClassName?: string;
  /** What the panel is to a screen reader: a menu of actions, a group of filters, or a small dialog. */
  role?: "menu" | "group" | "dialog";
  label?: string;
}) {
  const pop = usePopover({ hover });
  return (
    <div {...pop.rootProps} className={className}>
      {trigger({ ...pop.triggerProps, "aria-haspopup": role === "group" ? undefined : role }, pop.open)}
      {pop.open && <div role={role} aria-label={label} className={panelClassName}>{children(pop.close)}</div>}
    </div>
  );
}

/** A small dialog placed at a point over everything (a column's sort and
 *  filter menu, the column chooser): drawn into the page's end and on the
 *  popups' stack (`useLayer`), it keeps Tab inside, takes Escape before
 *  anything under it (a popup it sits over included), and closes on a press
 *  outside it and its `anchor`, and with `closeOnScroll` when the page
 *  scrolls or the window resizes under it (its place would be wrong). The
 *  caller places it (`style`) and measures it through `boxRef`. */
export function FloatingPanel({ label, onClose, boxRef, anchor, closeOnScroll = false, className = "", style, onKeyDown, children }: {
  label: string;
  onClose: () => void;
  boxRef: RefObject<HTMLDivElement | null>;
  anchor?: RefObject<HTMLElement | null>;
  closeOnScroll?: boolean;
  className?: string;
  style?: CSSProperties;
  onKeyDown?: (e: ReactKeyboardEvent) => void;
  children: ReactNode;
}) {
  useLayer(boxRef, onClose, true);
  // the latest onClose, so a caller's inline one does not re-subscribe the listeners (and restart the scroll grace)
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const openedAt = Date.now();
    const close = () => closeRef.current();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (boxRef.current && !boxRef.current.contains(t) && !anchor?.current?.contains(t)) close();
    };
    // a scroll right after opening is the page settling, not the person
    const onScroll = (e: Event) => { if (Date.now() - openedAt > 300 && !(e.target instanceof Node && boxRef.current?.contains(e.target))) close(); };
    window.addEventListener("mousedown", onDown);
    if (closeOnScroll) { window.addEventListener("scroll", onScroll, true); window.addEventListener("resize", close); }
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor, boxRef, closeOnScroll]);
  return createPortal(
    <div
      ref={boxRef}
      role="dialog"
      aria-label={label}
      className={`dt-menu menu-panel fixed z-[100] rounded-xl border bg-surface shadow-xl no-print ${className}`}
      style={style}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  );
}
