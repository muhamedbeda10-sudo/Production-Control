"use client";

import { HoverSelect } from "@/components/HoverSelect";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useLineKey } from "@/components/LineContext";
import { lineKey, type ProductLine } from "@/lib/domain/lines";
import { Search, X, FilterX, SlidersHorizontal } from "lucide-react";
import { TableExport, type ExportRows } from "@/components/TableExport";
import { STAGE_ICON } from "@/components/icons";
import { CLOSEOUT_PICK_LABEL } from "@/lib/domain/trackerSummary";
import { BAR_MOVED } from "@/components/barMoved";

/** Small consistent filter controls used by the filterable tables. */

// tiny store over sessionStorage so filter state survives navigation
const filterListeners = new Set<() => void>();
const subscribeFilters = (cb: () => void) => {
  filterListeners.add(cb);
  return () => {
    filterListeners.delete(cb);
  };
};

/** useState that survives navigation: the value is mirrored to
 *  sessionStorage, so leaving a page and coming back restores the search /
 *  filters exactly as they were (per browser tab; a new tab starts clean).
 *  useSyncExternalStore keeps hydration safe — the server snapshot is the
 *  default, and the stored value applies right after hydration. */
export function useSavedFilter(rawKey: string, initial = "") {
  // each product line keeps its own filters: "CF" or "Cut" means nothing on
  // the panels, and a value carried to the other line empties the screen with
  // no control on it to explain why
  const key = useLineKey(rawKey);
  const value = useSyncExternalStore(
    subscribeFilters,
    () => {
      try {
        return sessionStorage.getItem(`flt:${key}`) ?? initial;
      } catch {
        return initial;
      }
    },
    () => initial
  );
  const set = useCallback(
    (next: string) => {
      try {
        sessionStorage.setItem(`flt:${key}`, next);
      } catch {}
      filterListeners.forEach((l) => l());
    },
    [key]
  );
  return [value, set] as const;
}

/** The Plan Tracker's saved filters, per line — the search first. */
const TRACKER_FILTERS: Record<ProductLine, readonly string[]> = {
  TR: ["tracker.q", "tracker.status", "tracker.month", "tracker.deptStage", "tracker.closeoutCol", "tracker.material"],
  LV: ["lvtracker.q", "lvtracker.status", "lvtracker.month", "lvtracker.product", "lvtracker.family"],
};

/** Set the Plan Tracker of `line` to show one order when it is opened next:
 *  every saved filter off and the search on its MO — the closed ones too when
 *  the order is closed. For a link to the tracker from another screen. */
export function findOnTracker(line: ProductLine, mo: string, closed: boolean) {
  const [q, status, ...rest] = TRACKER_FILTERS[line];
  try {
    sessionStorage.setItem(`flt:${lineKey(line, q)}`, mo);
    sessionStorage.setItem(`flt:${lineKey(line, status)}`, closed ? "all" : "");
    for (const k of rest) sessionStorage.setItem(`flt:${lineKey(line, k)}`, "");
  } catch { /* storage unavailable — the tracker opens unfiltered */ }
  filterListeners.forEach((l) => l());
}

/** How long typing has to pause before a `settle` search filters the table. */
const SETTLE_MS = 250;

export function SearchBox({
  value,
  onChange,
  placeholder = "Search BOM / MO / KVA…",
  wide = false,
  settle = false,
  share = false,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** On a phone it shares its line with what follows it in the bar (a few
   *  icons) instead of taking the screen's width. */
  share?: boolean;
  /** The page's main search, in a toolbar's first row — room for its hint. */
  wide?: boolean;
  /** For a table of thousands of rows: the box answers every key, and the
   *  table filters once typing pauses (or on Enter / leaving the box) instead
   *  of re-rendering on each letter. */
  settle?: boolean;
}) {
  const [text, setText] = useState(value);
  // a change from outside (Reset filters, a chip's ✕) shows in the box
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setText(value);
  }
  const latest = useRef(onChange);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null);
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (pending.current !== null) latest.current(pending.current);
    pending.current = null;
  }, []);
  // what was typed goes to the filter it was typed for: before the setter
  // changes (the other line's filters) or the box leaves the page
  useEffect(() => {
    latest.current = onChange;
    return flush;
  }, [onChange, flush]);
  const change = (v: string) => {
    setText(v);
    pending.current = v;
    if (!settle || v === "") return flush();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SETTLE_MS);
  };
  return (
    <div className={`relative col-span-full sm:col-span-1 ${share ? "max-sm:flex-1 max-sm:basis-32 max-sm:min-w-0" : "max-sm:w-full max-sm:basis-full"}`}>
      <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
      <input
        type="search"
        value={text}
        onChange={(e) => change(e.target.value)}
        onBlur={flush}
        onKeyDown={(e) => { if (e.key === "Enter") flush(); }}
        placeholder={placeholder}
        aria-label={placeholder}
        className={`ctl pl-8 pr-7 w-full ${wide ? "sm:w-80" : "sm:w-60"} [&::-webkit-search-cancel-button]:hidden`}
      />
      {text && (
        <button
          type="button"
          onClick={() => change("")}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted hover:text-foreground rounded p-0.5 transition-colors"
          title="Clear"
          aria-label="Clear search"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/**
 * The one filter control: a dropdown whose label sits INSIDE it ("Status: All"),
 * opening its choices when the mouse rests on it (HoverSelect),
 * so a row of filters reads as a sentence and takes no extra width for
 * captions. When it is narrowing the rows it turns into an active chip with a
 * ✕ that puts it back to "All".
 */
export function FilterSelect({
  label,
  value,
  onChange,
  options,
  emptyValue = "",
  allLabel = "All",
  title,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  /** The value that means "no filter" ("" by default; some filters use "all"). */
  emptyValue?: string;
  allLabel?: string;
  title?: string;
}) {
  const active = value !== emptyValue;
  // the choices open when the mouse rests on the filter (HoverSelect)
  const all = options.some((o) => o.value === emptyValue) ? options : [{ value: emptyValue, label: allLabel }, ...options];
  const current = all.find((o) => o.value === value)?.label ?? allLabel;
  return (
    <span className={`filter-chip ${active ? "filter-chip-on" : ""}`} title={title}>
      <HoverSelect value={value} onChange={onChange} options={all} label={label} display={`${label}: ${current}`} />
      {active && (
        <button type="button" className="filter-chip-x" onClick={() => onChange(emptyValue)} aria-label={`Clear ${label}`} title={`Clear ${label}`}>
          <X size={13} />
        </button>
      )}
    </span>
  );
}

/** A filter of the shared bar — the same control under its older name. */
export function SelectFilter({
  value,
  onChange,
  options,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  label: string;
}) {
  return <FilterSelect label={label} value={value} onChange={onChange} options={options} />;
}

type FilterIcon = React.ComponentType<{ size?: number; className?: string }>;

/** A filter toggle shown as an icon, not a word — the bar stays short. Its
 *  name is its tooltip and what a screen reader reads; a count, when given,
 *  sits beside the icon. */
export function IconToggle({
  label,
  icon: Icon,
  pressed,
  onClick,
  count,
}: {
  label: string;
  icon: FilterIcon;
  pressed: boolean;
  onClick: () => void;
  count?: number;
}) {
  return (
    <button
      type="button"
      className={`chip-toggle chip-icon ${count === undefined ? "" : "chip-icon-count"}`}
      aria-pressed={pressed}
      onClick={onClick}
      title={label}
      aria-label={count === undefined ? label : `${label} (${count})`}
    >
      <Icon size={15} aria-hidden />
      {count !== undefined && <span className="tabnum">{count}</span>}
    </button>
  );
}

/** the ERP's pick in the Plan Tracker's Dept filter, monthly and weekly: the
 *  Close-out log's icon, standing where the Close-out column does. */
export function CloseoutPick({ pressed, onToggle }: { pressed: boolean; onToggle: () => void }) {
  return <IconToggle icon={STAGE_ICON.Closeout} pressed={pressed} onClick={onToggle} label={CLOSEOUT_PICK_LABEL} />;
}

/** On a phone, filters fold behind one "Filters" chip so the search and the
 *  table stay in sight; from a small tablet up they show inline as before. */
export function PhoneFold({ active, children }: { active: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        // no chip where the page shows no filter at all (a layout that hides every one)
        className="chip-toggle sm:hidden inline-flex items-center gap-1.5 has-[+div:empty]:hidden"
        aria-expanded={open}
        aria-pressed={open || active}
        onClick={() => setOpen((v) => !v)}
      >
        <SlidersHorizontal size={13} aria-hidden />Filters{active ? " · on" : ""}
      </button>
      <div className={open ? "contents" : "max-sm:hidden sm:contents"}>{children}</div>
    </>
  );
}

export function FilterBar({
  children,
  head,
  actions,
  count,
  total,
  onReset,
  hasActive,
  showCount = true,
  showReset = true,
  exportRows,
  last,
  lift = true,
  wrapUp = false,
}: {
  children: React.ReactNode;
  /** An optional first row above the filters: the view switch and search. */
  head?: React.ReactNode;
  /** The page's actions (export, print), at the end of the first row. */
  actions?: React.ReactNode;
  count: number;
  total: number;
  onReset: () => void;
  hasActive: boolean;
  showCount?: boolean; // worklists hide the row count — the bar stays lean
  showReset?: boolean;
  /** The page's own rows for the Excel icon, in place of the table's cells. */
  exportRows?: ExportRows;
  /** A page icon after everything else, the export icons included — the very end of the bar. */
  last?: React.ReactNode;
  /** Off: the bar stays over its table even where the top bar has room for it. */
  lift?: boolean;
  /** On: the bar always goes up into the top bar (a laptop up), the top bar
   *  growing to a second row when the bar doesn't fit on one — every screen
   *  shows it in the same place. */
  wrapUp?: boolean;
}) {
  const countText = (
    <span className="text-xs text-muted tabnum whitespace-nowrap" aria-live="polite">
      {count === total ? `${total.toLocaleString("en-US")} rows` : <><b className="text-foreground font-semibold">{count.toLocaleString("en-US")}</b> of {total.toLocaleString("en-US")} rows</>}
    </span>
  );
  const reset = showReset && hasActive && (
    <button type="button" onClick={onReset} className="btn btn-ghost btn-sm text-bad-fg justify-self-start">
      <FilterX size={13} />
      Reset filters
    </button>
  );
  if (head || actions) {
    // ONE row: what you are looking at (the view, the search), how it is
    // narrowed, and on the right the count and any action. A phone keeps the
    // view and the search in sight and folds the rest behind "Filters".
    return (
      <LiftedBar className="no-print toolbar toolbar-row" lift={lift} wrapUp={wrapUp} retry={hasActive}>
        {head}
        <PhoneFold active={hasActive}>
          {children}
          {reset}
        </PhoneFold>
        <span className="ms-auto flex flex-wrap items-center gap-2">
          {showCount && countText}
          {actions}
          <TableExport rows={exportRows} />
          {last}
        </span>
      </LiftedBar>
    );
  }
  return (
    // phones get one column — the search, then each filter the screen's
    // width, one under the other; ≥sm it flows as the usual inline bar
    <LiftedBar className="no-print toolbar toolbar-row grid grid-cols-1 items-end sm:flex sm:items-center" lift={lift} wrapUp={wrapUp} retry={hasActive}>
      {children}
      {showCount && <span className="col-span-full sm:col-span-1 sm:mr-auto">{countText}</span>}
      {hasActive && <span className={showCount ? "" : "sm:ml-auto"}>{reset}</span>}
      <span className={`empty:hidden has-[[data-table-export].hidden]:hidden ${showCount || hasActive ? "" : "sm:ml-auto"}`}><TableExport rows={exportRows} /></span>
      {last}
    </LiftedBar>
  );
}

/** Where the bar sits now: up in the top bar, or over its table. `downWidth`
 *  is the top bar's free room when it last came down — the room has to change
 *  (the window, the sidebar) before it is tried up there again. */
type Lift = { up: boolean; downWidth: number };

/** True when the bar, laid out as one line in the slot, fits its room. */
function fitsSlot(el: HTMLElement, slot: HTMLElement): boolean {
  const room = slot.getBoundingClientRect().width;
  return room > 0 && el.getBoundingClientRect().width <= room + 0.5;
}

/** Puts the bar up in the top bar (#top-slot, components/AppNav) when it fits
 *  there, else back where the page draws it (just before `anchor`). Only DOM
 *  moves, read and written in one go, so nothing is painted in between; the
 *  element that had the focus (the search box, typing) keeps it. */
function settle(el: HTMLElement, anchor: HTMLElement, st: Lift, retry: boolean, className?: string, wrapUp = false) {
  const parent = anchor.parentNode;
  if (!parent) return;
  const was = el.isConnected ? st.up : null;
  if (className !== undefined && el.className !== className) el.className = className;
  const wasWrapped = el.hasAttribute("data-wrap");
  const slot = document.getElementById("top-slot");
  const focused = document.activeElement instanceof HTMLElement && el.contains(document.activeElement) ? document.activeElement : null;
  const down = () => {
    el.removeAttribute("data-wrap");
    if (el.parentNode !== parent || el.nextSibling !== anchor) parent.insertBefore(el, anchor);
    st.up = false;
    st.downWidth = slot ? slot.getBoundingClientRect().width : 0;
  };
  // one bar up there at a time: a second one on the page stays over its table
  const taken = !!slot?.firstElementChild && slot.firstElementChild !== el;
  if (!slot || taken) down();
  else if (wrapUp) {
    // always up while the slot shows (a laptop up): one line when it fits,
    // else the top bar takes a second row — measured on one line first
    el.removeAttribute("data-wrap");
    if (el.parentNode !== slot) slot.appendChild(el);
    if (slot.getBoundingClientRect().width <= 0) down();
    else {
      st.up = true;
      if (!fitsSlot(el, slot)) el.setAttribute("data-wrap", "");
    }
  }
  else if (st.up) { if (!fitsSlot(el, slot)) down(); }
  else if (retry || !el.isConnected || slot.getBoundingClientRect().width !== st.downWidth) {
    slot.appendChild(el);
    if (fitsSlot(el, slot)) st.up = true;
    else down();
  }
  if (focused && document.activeElement !== focused) focused.focus({ preventScroll: true });
  // the page under it grew or shrank by the bar: the table filling the window measures again (components/TableFill)
  syncBarHeight(slot);
  if (was !== st.up || wasWrapped !== el.hasAttribute("data-wrap")) window.dispatchEvent(new Event(BAR_MOVED));
}

/** The top bar on a second row (a wrapped bar up there): --bar-h follows its
 *  real height, so the pages that fill the window under it (--page-fill) and
 *  what sits under it still fit; back to the stylesheet's own otherwise. */
function syncBarHeight(slot: HTMLElement | null) {
  const top = slot?.closest<HTMLElement>(".app-top");
  const root = document.documentElement.style;
  if (top && slot?.querySelector(":scope > [data-wrap]")) {
    const h = `${Math.ceil(top.getBoundingClientRect().height)}px`;
    if (root.getPropertyValue("--bar-h") !== h) root.setProperty("--bar-h", h);
  } else if (root.getPropertyValue("--bar-h")) root.removeProperty("--bar-h");
}

/** The filter bar's own element. Drawn in place until the page is live, then
 *  into a node of its own that moves up into the top bar while the bar fits
 *  there on one line, and back over the table when it doesn't — the node
 *  moves, React's tree under it stays, so the menus and the search keep their
 *  state. `retry` changing (the filters set or cleared — the chips change
 *  width) tries the top bar again. */
const noSubscribe = () => () => {};

/** Any page's one bar of filters and tools (a filter bar, a log's period and
 *  search): it moves up into the top bar while it fits there — see FilterBar. */
export function LiftedBar({ className, lift = true, wrapUp = false, retry, children }: { className: string; lift?: boolean; wrapUp?: boolean; retry?: unknown; children: React.ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  // the node the bar is drawn into once live — the server and the hydrating
  // pass draw it in place, as before
  const [node] = useState(() => (typeof document === "undefined" ? null : document.createElement("div")));
  const live = useSyncExternalStore(noSubscribe, () => true, () => false);
  const host = lift && live ? node : null;
  const st = useRef<Lift>({ up: false, downWidth: -1 });
  const lastRetry = useRef(retry);

  // off the page with it when the bar goes (or stops lifting)
  useEffect(() => {
    if (!host) return;
    return () => {
      host.remove();
      syncBarHeight(document.getElementById("top-slot"));
      st.current = { up: false, downWidth: -1 };
    };
  }, [host]);

  // every render: the class, then where it sits — before the paint
  useLayoutEffect(() => {
    const a = anchor.current;
    if (!host || !a) return;
    const changed = lastRetry.current !== retry;
    lastRetry.current = retry;
    settle(host, a, st.current, changed, className, wrapUp);
  });

  // the room changing (the window, the sidebar) or the bar's own width
  // changing without a render here (the export icons showing): settled on the
  // next frame, so the observer never sees its own move
  useEffect(() => {
    const a = anchor.current;
    const slot = document.getElementById("top-slot");
    if (!host || !a || !slot) return;
    let frame = 0;
    const obs = new ResizeObserver(() => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; settle(host, a, st.current, false, undefined, wrapUp); });
    });
    obs.observe(slot);
    obs.observe(host);
    return () => { obs.disconnect(); cancelAnimationFrame(frame); };
  }, [host, wrapUp]);

  return (
    <>
      {host ? createPortal(children, host) : <div className={className}>{children}</div>}
      <span ref={anchor} hidden />
    </>
  );
}
