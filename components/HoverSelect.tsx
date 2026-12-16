"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import { typeAheadIndex } from "@/lib/domain/keyNav";
import { MULTI_SEP, filterValues } from "@/lib/domain/filterAddress";

/** Over this many choices, the list opens with a search box over them. */
const SEARCH_FROM = 8;

/** The clock, read in event handlers only. */
const clock = () => Date.now();

// The app's filter dropdown: it opens when the mouse rests on it (and on a
// click, a tap, or Enter / ↓ from the keyboard), lists its choices, and
// closes when the mouse leaves, a choice is made, Escape is pressed or the
// page is clicked elsewhere. A select-only combobox over a listbox, so a screen
// reader and the keyboard work it like a select: ↑ / ↓ move, Page Up / Down
// by ten, Home / End jump, typing a choice's first letters jumps to it,
// Enter / Space / Alt+↑ pick, Escape and Tab close it.

export interface HoverOption {
  value: string;
  label: string;
  /** A heading the option sits under (the options of one group come together). */
  group?: string;
  /** Words beside the label, muted (an MO's FG · BOM); the search finds them too. */
  hint?: string;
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
  onActive,
  multi = false,
  emptyValue = "",
  hover = true,
  startOpen = false,
  onClose,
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
  /** Called as the choices are opened on purpose (a click, a tap, the keyboard; not the mouse resting on it): a filter
   *  that moves the page gets its first choices' pages ready (useAddressFilter). */
  onOpen?: () => void;
  /** The choice other than the current one that the pointer or the keyboard is on, null when none (closed, or back on
   *  the current one): a filter that moves the page gets that page ready once it rests there (useAddressFilter). */
  onActive?: (value: string | null) => void;
  /** Several choices at once: each choice ticks on and off and the list stays open; the value is them joined by
   *  MULTI_SEP, in the list's order; the choice of `emptyValue` ("All") clears them. */
  multi?: boolean;
  emptyValue?: string;
  /** Opens when the mouse rests on it (a filter's bar); false in a form, where it opens on a click or the keyboard. */
  hover?: boolean;
  /** Open on mount (a table cell edited in place, #931), its search box taking the typing. */
  startOpen?: boolean;
  /** Called as it closes (a pick or not): a cell edited in place goes back to its text. */
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [active, setActive] = useState(startOpen ? 0 : -1);
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const byHover = useRef(0); // when the mouse opened it: the click that follows keeps it open instead of closing it
  const id = useId();
  const picked = multi ? new Set(filterValues(value)) : null;
  const isOn = (o: HoverOption) => (picked ? (o.value === emptyValue ? picked.size === 0 : picked.has(o.value)) : o.value === value);
  // a long list opens with a search box: the choices that hold what is typed, "All" always first
  const [query, setQuery] = useState("");
  const searchable = options.length > SEARCH_FROM;
  const needle = query.trim().toLowerCase();
  const shown = needle ? options.filter((o) => o.value === emptyValue || `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(needle)) : options;
  const chosen = shown.findIndex(isOn);
  const search = useRef<HTMLInputElement>(null);

  const asked = useRef(false); // onOpen ran for this opening
  /** Open it; `onPurpose` (a click, a tap, the keyboard, not the mouse resting on it) also gets choices ready. */
  const show = (onPurpose: boolean) => {
    if (disabled) return;
    if (leave.current) { clearTimeout(leave.current); leave.current = null; }
    if (!open) { setActive(chosen >= 0 ? chosen : 0); asked.current = false; setQuery(""); }
    if (onPurpose && !asked.current) { asked.current = true; onOpen?.(); }
    setOpen(true);
    // opened on purpose, a long list's search box takes the typing (a mouse resting on it moves no focus)
    if (onPurpose && searchable) requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
  };
  const hide = () => { if (leave.current) clearTimeout(leave.current); leave.current = null; setOpen(false); onClose?.(); };
  // the choice it is on, for onActive (a ref: the callers' arrow functions change on every render)
  const activeTo = useRef(onActive);
  useEffect(() => { activeTo.current = onActive; });
  const on = open && !multi ? shown[active]?.value : undefined;
  useEffect(() => { activeTo.current?.(on !== undefined && on !== value ? on : null); }, [on, value]);
  const pick = (i: number) => {
    const o = shown[i];
    if (!o) return;
    if (picked) {
      // several at once: the choice ticks on or off and the list stays open; "All" clears them all
      if (o.value === emptyValue) { if (picked.size) onChange(emptyValue); return; }
      const next = new Set(picked);
      if (next.has(o.value)) next.delete(o.value); else next.add(o.value);
      onChange(options.filter((x) => next.has(x.value)).map((x) => x.value).join(MULTI_SEP) || emptyValue);
      return;
    }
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
  // a cell edited in place opens its list at once, its search box taking the typing
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  useEffect(() => { if (startOpen) (search.current ?? trigger.current)?.focus({ preventScroll: true }); }, []);
  // near the screen's right edge the list opens leftwards, never off the screen
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const m = menu.current;
    if (!open || !m) return;
    // in a popup the list is laid over it (fixed), below the control or above it when the room is there, so the
    // popup's own scroll never cuts it; a scroll of the popup closes it
    const box = m.closest(".modal-body"), t = trigger.current;
    if (box && t) {
      const r = t.getBoundingClientRect(), below = window.innerHeight - r.bottom - 12, up = below < 240 && r.top > below;
      Object.assign(m.style, { position: "fixed", left: `${r.left}px`, minWidth: `${r.width}px`, top: up ? "auto" : `${r.bottom + 4}px`,
        bottom: up ? `${window.innerHeight - r.top + 4}px` : "auto", maxHeight: `${Math.min(352, up ? r.top - 12 : below)}px` });
      const over = m.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
      if (over > 0) m.style.left = `${Math.max(8, r.left - over)}px`;
      const away = () => hide();
      box.addEventListener("scroll", away, { passive: true });
      return () => box.removeEventListener("scroll", away);
    }
    m.removeAttribute("data-end");
    if (m.getBoundingClientRect().right > document.documentElement.clientWidth - 8) m.setAttribute("data-end", "");
  }, [open]);
  // the option moved to stays in sight in a long list
  useEffect(() => {
    if (open && active >= 0) list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  // type-ahead: the letters typed within half a second find the next choice starting with them ("Pl" → "Plan 49");
  // one letter typed again walks through the choices that start with it
  const typed = useRef({ text: "", at: 0 });
  const seek = (ch: string): number => {
    const now = clock();
    const t = typed.current;
    t.text = now - t.at < 500 ? t.text + ch : ch;
    t.at = now;
    return typeAheadIndex(shown.map((o) => o.label), t.text, open ? active : chosen);
  };

  const onKey = (e: KeyboardEvent) => {
    if (disabled) return;
    const printable = e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); show(true); }
      else if (e.key === "Home" || e.key === "End") { e.preventDefault(); show(true); setActive(e.key === "Home" ? 0 : shown.length - 1); }
      else if (printable) { e.preventDefault(); const i = seek(e.key); show(true); if (i >= 0) setActive(i); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); hide(); }
    else if (e.key === "ArrowDown" && e.altKey) { e.preventDefault(); }
    else if (e.key === "ArrowUp" && e.altKey) { e.preventDefault(); pick(active); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "PageDown") { e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 10)); }
    else if (e.key === "PageUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 10)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(shown.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(active); }
    else if (e.key === "Tab") hide();
    else if (printable) { e.preventDefault(); const i = seek(e.key); if (i >= 0) setActive(i); }
  };

  const text = display ?? options.find(isOn)?.label ?? "";
  // the search box: the arrows, Enter and Escape work the list while typing goes into it
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key.length === 1 || e.key === "Backspace" || e.key === "Delete" || e.key === "ArrowLeft" || e.key === "ArrowRight") return;
    if (e.key === " ") return;
    onKey(e);
    if (e.key === "Escape" || (e.key === "Enter" && !multi)) trigger.current?.focus();
  };
  return (
    <span
      ref={root}
      className={`hs ${className}`}
      // only a mouse opens it by resting on it — a tap would open and close it at once
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse" || !hover) return;
        // back over it before the leave timer ran (the gap above the list): stay open
        if (leave.current) { clearTimeout(leave.current); leave.current = null; }
        if (!open) { byHover.current = clock(); show(false); }
      }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse" && open && hover) leave.current = setTimeout(hide, 180); }}
    >
      {/* the APG "select-only combobox": the trigger is the combobox, its name the filter's and its value what it
          reads, so a screen reader follows the choice the arrows are on (aria-activedescendant) — a plain button
          cannot carry that (audit UI-14) */}
      <button
        ref={trigger}
        type="button"
        role="combobox"
        className="ctl hs-trigger"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        title={title}
        disabled={disabled}
        onClick={() => (open && clock() - byHover.current > 600 ? hide() : show(true))}
        onKeyDown={onKey}
      >
        <span className="hs-text">{text}</span>
        <ChevronDown size={14} aria-hidden className="hs-chev" />
      </button>
      {/* always in the page (hidden while closed), so its choices are there to be read */}
      {(
        <div ref={menu} className="hs-menu" hidden={!open}>
        {searchable && (
          <input ref={search} type="search" className="hs-search" placeholder={`Search ${label.toLowerCase()}…`} aria-label={`Search ${label}`}
            aria-controls={`${id}-list`} aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
            value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onSearchKey} spellCheck={false} autoComplete="off" />
        )}
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label} aria-multiselectable={multi || undefined} className="hs-list">
          {shown.length === (needle && options.some((o) => o.value === emptyValue) ? 1 : 0) && <li role="presentation" className="hs-none">No match</li>}
          {shown.map((o, i) => {
            // a group's heading over its first option
            const head = o.group && o.group !== shown[i - 1]?.group ? o.group : null;
            return [
              head ? <li key={`g-${head}`} role="presentation" className="hs-group">{head}</li> : null,
              <li
                key={o.value}
                id={`${id}-${i}`}
                data-i={i}
                role="option"
                aria-selected={isOn(o)}
                className={`hs-option ${i === active ? "hs-active" : ""} ${multi ? "hs-multi" : ""}`}
                onPointerEnter={() => setActive(i)}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => pick(i)}
              >
                {multi && <span className={`hs-tick ${isOn(o) ? "hs-tick-on" : ""}`} aria-hidden />}
                {o.hint ? <><span className="hs-label">{o.label}</span><span className="hs-hint">{o.hint}</span></> : o.label}
              </li>,
            ];
          })}
        </ul>
        </div>
      )}
    </span>
  );
}
