"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { popupOpen } from "@/components/Modal";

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
