"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";

// The app's filter dropdown: it opens when the mouse rests on it (and on a
// click, a tap, or Enter / ↓ from the keyboard), lists its choices, and
// closes when the mouse leaves, a choice is made, Escape is pressed or the
// page is clicked elsewhere. A listbox, so a screen reader and the keyboard
// work it like a select: ↑ / ↓ move, Home / End jump, Enter picks.

export interface HoverOption {
  value: string;
  label: string;
  /** A heading the option sits under (the options of one group come together). */
  group?: string;
}

export function HoverSelect({
  value,
  onChange,
  options,
  label,
  display,
  className = "",
  title,
  disabled = false,
  onOpen,
}: {
  value: string;
  onChange: (v: string) => void;
  options: readonly HoverOption[];
  /** What the control is, for a screen reader ("Status"). */
  label: string;
  /** What the closed control reads; the chosen option's label by default. */
  display?: string;
  className?: string;
  title?: string;
  disabled?: boolean;
  /** Called as the choices open: a filter that moves the page gets its choices' pages ready (useAddressFilter). */
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const byHover = useRef(0); // when the mouse opened it: the click that follows keeps it open instead of closing it
  const id = useId();
  const chosen = options.findIndex((o) => o.value === value);

  const show = () => {
    if (disabled) return;
    if (leave.current) { clearTimeout(leave.current); leave.current = null; }
    setActive(chosen >= 0 ? chosen : 0);
    if (!open) onOpen?.();
    setOpen(true);
  };
  const hide = () => { if (leave.current) clearTimeout(leave.current); leave.current = null; setOpen(false); };
  const pick = (i: number) => {
    const o = options[i];
    if (!o) return;
    hide();
    if (o.value !== value) onChange(o.value);
    trigger.current?.focus();
  };

  // a click or tap anywhere else closes it
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) hide(); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  useEffect(() => () => { if (leave.current) clearTimeout(leave.current); }, []);
  // the option moved to stays in sight in a long list
  useEffect(() => {
    if (open && active >= 0) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const onKey = (e: KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); hide(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(options.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(active); }
    else if (e.key === "Tab") hide();
  };

  const text = display ?? options[chosen]?.label ?? "";
  return (
    <span
      ref={root}
      className={`hs ${className}`}
      // only a mouse opens it by resting on it — a tap would open and close it at once
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        // back over it before the leave timer ran (the gap above the list): stay open
        if (leave.current) { clearTimeout(leave.current); leave.current = null; }
        if (!open) { byHover.current = Date.now(); show(); }
      }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse" && open) leave.current = setTimeout(hide, 180); }}
    >
      <button
        ref={trigger}
        type="button"
        className="ctl hs-trigger"
        aria-label={`${label}: ${options[chosen]?.label ?? text}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        title={title}
        disabled={disabled}
        onClick={() => (open && Date.now() - byHover.current > 600 ? hide() : show())}
        onKeyDown={onKey}
      >
        <span className="hs-text">{text}</span>
        <ChevronDown size={14} aria-hidden className="hs-chev" />
      </button>
      {/* always in the page (hidden while closed), so its choices are there to be read */}
      {(
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label} className="hs-menu" hidden={!open}>
          {options.map((o, i) => {
            // a group's heading over its first option
            const head = o.group && o.group !== options[i - 1]?.group ? o.group : null;
            return [
              head ? <li key={`g-${head}`} role="presentation" className="hs-group">{head}</li> : null,
              <li
                key={o.value}
                id={`${id}-${i}`}
                data-i={i}
                role="option"
                aria-selected={i === chosen}
                className={`hs-option ${i === active ? "hs-active" : ""}`}
                onPointerEnter={() => setActive(i)}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
              >
                {o.label}
              </li>,
            ];
          })}
        </ul>
      )}
    </span>
  );
}
