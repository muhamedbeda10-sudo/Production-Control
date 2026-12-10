"use client";

import { HoverSelect } from "@/components/HoverSelect";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLineKey } from "@/components/LineContext";
import { lineKey, type ProductLine } from "@/lib/domain/lines";
import { Search, X, FilterX, SlidersHorizontal } from "lucide-react";
import { TableExport, type ExportRows } from "@/components/TableExport";
import { STAGE_ICON } from "@/components/icons";
import { CLOSEOUT_PICK_LABEL } from "@/lib/domain/trackerSummary";
import { LiftedBar } from "@/components/LiftedBar";
import { usePopover } from "@/components/Popover";
import { useSearchParams } from "next/navigation";
import { FILTER_PARAMS, filterFromAddress, filterParam, groupInAddress, historyMode, queryWith } from "@/lib/domain/filterAddress";

/** Small consistent filter controls used by the filterable tables. */

// tiny store over sessionStorage so filter state survives navigation
const filterListeners = new Set<() => void>();
const subscribeFilters = (cb: () => void) => {
  filterListeners.add(cb);
  return () => {
    filterListeners.delete(cb);
  };
};

const readStored = (key: string): string | null => {
  try { return sessionStorage.getItem(`flt:${key}`); } catch { return null; }
};
const writeStored = (key: string, v: string) => {
  try { sessionStorage.setItem(`flt:${key}`, v); } catch { /* kept in the address only */ }
};
const noSubscribe = () => () => {};
let pushedThisTask = false;
/** False while the server draws the page and while the browser takes it over; true after. */
const useHydrated = () => useSyncExternalStore(noSubscribe, () => true, () => false);

/** A screen's filter, kept in the address and in the browser (lib/domain/filterAddress.ts):
 *  the address is the truth — a link, a bookmark and Back all land on what it names — and the
 *  browser keeps the last value (per tab, per line), so a screen opened again from the menu
 *  reopens on it: on that first draw the kept filters are written into the address. A key no
 *  group lists is kept in the browser only. Search typed letter by letter replaces the history
 *  entry; any other pick adds one, so Back undoes it. */
export function useSavedFilter(rawKey: string, initial = "") {
  // each product line keeps its own filters: "CF" or "Cut" means nothing on
  // the panels, and a value carried to the other line empties the screen with
  // no control on it to explain why
  const key = useLineKey(rawKey);
  const at = filterParam(rawKey);
  const search = useSearchParams();
  const stored = useSyncExternalStore(subscribeFilters, () => readStored(key), () => null);
  const value = at ? filterFromAddress(rawKey, search, initial) : (stored ?? initial);
  const inAddress = at ? groupInAddress(at.group, search) : false;

  // first draw: the address names none of the screen's filters → the kept ones go into it
  useEffect(() => {
    if (!at || inAddress) return;
    const kept = readStored(key);
    if (kept === null || kept === initial) return;
    window.history.replaceState(null, "", `${window.location.pathname}${queryWith(window.location.search, at.param, kept, initial)}`);
    // once, on arrival: later changes come through set or the browser's Back
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // whatever the address shows (a link, Back) is what the screen reopens on
  useEffect(() => { if (at) writeStored(key, value); }, [at, key, value]);

  const set = useCallback(
    (next: string) => {
      writeStored(key, next);
      if (at) {
        const url = `${window.location.pathname}${queryWith(window.location.search, at.param, next, initial)}`;
        // one pick that sets several filters at once (Reset, a line that clears the stage) is one step back
        if (historyMode(at.param) === "push" && !pushedThisTask) {
          pushedThisTask = true;
          queueMicrotask(() => { pushedThisTask = false; });
          window.history.pushState(null, "", url);
        } else window.history.replaceState(null, "", url);
      }
      filterListeners.forEach((l) => l());
    },
    [key, at, initial]
  );
  return [value, set] as const;
}

/** Whether a screen's table may draw: the address names its filters, or the
 *  browser has handed over the ones it kept. Until then the screen shows a
 *  skeleton, so a table is drawn once, never first with the wrong filters
 *  (PERF-1). */
export function useFiltersReady(group: string): boolean {
  const hydrated = useHydrated();
  const search = useSearchParams();
  const line = useLineKey(group);
  const pending = useSyncExternalStore(
    subscribeFilters,
    () => Object.keys(FILTER_PARAMS[group] ?? {}).some((name) => !!readStored(`${line}.${name}`)),
    () => true,
  );
  return groupInAddress(group, search) || (hydrated && !pending);
}

/** The Plan Tracker's saved filters, per line — the search first. */
const TRACKER_FILTERS: Record<ProductLine, readonly string[]> = {
  TR: ["tracker.q", "tracker.status", "tracker.month", "tracker.deptStage", "tracker.closeoutCol", "tracker.material"],
  LV: ["lvtracker.q", "lvtracker.status", "lvtracker.month", "lvtracker.product"],
  // the meter boxes share the panels' table: the same filters, kept apart by the line (useLineKey)
  MB: ["lvtracker.q", "lvtracker.status", "lvtracker.month", "lvtracker.product"],
};

/** Set the Plan Tracker of `line` to show one order when it is opened next:
 *  every saved filter off and the search on its MO — the closed ones too when
 *  the order is closed. Returns the same as address parameters (`&q=…`), to
 *  add to the tracker's link: the address names the search, so every other
 *  filter is off there too (lib/domain/filterAddress.ts). */
export function findOnTracker(line: ProductLine, mo: string, closed: boolean): string {
  const [q, status, ...rest] = TRACKER_FILTERS[line];
  try {
    sessionStorage.setItem(`flt:${lineKey(line, q)}`, mo);
    sessionStorage.setItem(`flt:${lineKey(line, status)}`, closed ? "all" : "");
    for (const k of rest) sessionStorage.setItem(`flt:${lineKey(line, k)}`, "");
  } catch { /* storage unavailable — the address still carries the search */ }
  filterListeners.forEach((l) => l());
  return `&${new URLSearchParams(closed ? { q: mo, status: "all" } : { q: mo })}`;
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
    <div className={`bar-search relative col-span-full sm:col-span-1 ${share ? "max-sm:flex-1 max-sm:basis-32 max-sm:min-w-0" : "max-sm:w-full max-sm:basis-full"}`}>
      <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
      <input
        type="search"
        value={text}
        onChange={(e) => change(e.target.value)}
        onBlur={flush}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) flush(); }}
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
  onOpen,
  onActive,
  required = false,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  /** Called as its choices are opened on purpose (HoverSelect): a filter that moves the page gets the first ones ready. */
  onOpen?: () => void;
  /** The choice the pointer or keyboard is on (HoverSelect): a filter that moves the page gets that one ready. */
  onActive?: (value: string | null) => void;
  /** A pick that is never "no filter" (a day, a plan, rows per page): only its options, no "All", never a chip with ✕. */
  required?: boolean;
  disabled?: boolean;
  /** The value that means "no filter" ("" by default; some filters use "all"). */
  emptyValue?: string;
  allLabel?: string;
  title?: string;
}) {
  const active = !required && value !== emptyValue;
  // the choices open when the mouse rests on the filter (HoverSelect)
  const all = required || options.some((o) => o.value === emptyValue) ? options : [{ value: emptyValue, label: allLabel }, ...options];
  const current = all.find((o) => o.value === value)?.label ?? allLabel;
  return (
    <span className={`filter-chip ${active ? "filter-chip-on" : ""}`} title={title}>
      <HoverSelect value={value} onChange={onChange} options={all} label={label} display={`${label}: ${current}`} onOpen={onOpen} onActive={onActive} disabled={disabled} />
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
  short,
}: {
  label: string;
  icon: FilterIcon;
  pressed: boolean;
  onClick: () => void;
  count?: number;
  /** A word or two shown beside the icon on a touch screen, where the tooltip never shows ("Cut", "Weld"). */
  short?: string;
}) {
  return (
    <button
      type="button"
      className={`chip-toggle chip-icon ${count === undefined ? "" : "chip-icon-count"}`}
      aria-pressed={pressed}
      onClick={onClick}
      title={label}
      // the count after a colon, not in brackets: a name must hold what the button shows (WCAG 2.5.3)
      aria-label={count === undefined ? label : `${label}: ${count}`}
    >
      <Icon size={15} aria-hidden />
      {short && <span className="chip-short" aria-hidden>{short}</span>}
      {count !== undefined && <span className="tabnum">{count}</span>}
    </button>
  );
}

/** the ERP's pick in the Plan Tracker's Dept filter, monthly and weekly: the
 *  Close-out log's icon, standing where the Close-out column does. */
export function CloseoutPick({ pressed, onToggle }: { pressed: boolean; onToggle: () => void }) {
  return <IconToggle icon={STAGE_ICON.Closeout} pressed={pressed} onClick={onToggle} label={CLOSEOUT_PICK_LABEL} short="Closed" />;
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

/** The filters a page uses now and then (Beda 09-12: one clean bar): behind one "More filters" chip, with a count of the
 *  ones in use, and with `withExport` the table's export (the page's FilterBar then has exportHere={false}).
 *  Closes on a click outside it or on Escape. */
export function MoreFilters({ active, withExport = false, children }: { active: number; withExport?: boolean; children: React.ReactNode }) {
  const { open, rootProps, triggerProps } = usePopover();
  return (
    // a phone shows them in its folded "Filters" with the rest (no popover off the screen's edge)
    <div {...rootProps} className="relative max-sm:contents">
      <button {...triggerProps} className="chip-toggle inline-flex items-center gap-1.5 whitespace-nowrap max-sm:hidden" aria-pressed={active > 0}>
        <SlidersHorizontal size={13} aria-hidden />More filters{active ? ` · ${active}` : ""}
      </button>
      <div role="group" aria-label="More filters" className={`menu-panel max-sm:contents sm:absolute sm:left-0 sm:top-[calc(100%+8px)] sm:z-40 sm:w-[24rem] sm:flex-col sm:items-start sm:gap-3 sm:rounded-xl sm:border sm:bg-surface sm:p-3 sm:text-foreground sm:shadow-xl ${open ? "sm:flex" : "sm:hidden"}`}>
        {children}
        {withExport && <span className="flex items-center gap-2 text-sm"><span className="filter-label">Export the table</span><TableExport /></span>}
      </div>
    </div>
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
  exportHere = true,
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
  /** false: the page puts the export icons elsewhere (in its More filters). */
  exportHere?: boolean;
}) {
  const countText = (
    <span className="text-xs text-muted tabnum whitespace-nowrap" aria-live="polite">
      {count === total ? `${total.toLocaleString("en-US")} rows` : <><b className="text-foreground font-semibold">{count.toLocaleString("en-US")}</b> of {total.toLocaleString("en-US")} rows</>}
    </span>
  );
  const reset = showReset && hasActive && (
    <button type="button" onClick={onReset} className="btn btn-danger btn-sm justify-self-start">
      <FilterX size={13} />
      Reset filters
    </button>
  );
  if (head || actions) {
    // ONE row: what you are looking at (the view, the search), how it is
    // narrowed, and on the right the count and any action. A phone keeps the
    // view and the search in sight and folds the rest behind "Filters".
    return (
      <LiftedBar className="no-print toolbar toolbar-row">
        {head}
        <PhoneFold active={hasActive}>
          {children}
          {reset}
        </PhoneFold>
        <span className="ms-auto flex flex-wrap items-center gap-2">
          {showCount && countText}
          {actions}
          {exportHere && <TableExport rows={exportRows} />}
          {last}
        </span>
      </LiftedBar>
    );
  }
  return (
    // phones get one column — the search, then each filter the screen's
    // width, one under the other; ≥sm it flows as the usual inline bar
    <LiftedBar className="no-print toolbar toolbar-row grid grid-cols-1 items-end sm:flex sm:items-center">
      {children}
      {showCount && <span className="col-span-full sm:col-span-1 sm:mr-auto">{countText}</span>}
      {hasActive && <span className={showCount ? "" : "sm:ml-auto"}>{reset}</span>}
      <span className={`empty:hidden has-[[data-table-export].hidden]:hidden ${showCount || hasActive ? "" : "sm:ml-auto"}`}><TableExport rows={exportRows} /></span>
      {last}
    </LiftedBar>
  );
}
