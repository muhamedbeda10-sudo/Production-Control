"use client";

import { HoverSelect } from "@/components/HoverSelect";
import { useCallback, useEffect, useRef, useState } from "react";
import { Search, X, FilterX, SlidersHorizontal } from "lucide-react";
import { TableExport, type ExportRows } from "@/components/TableExport";
import { LiftedBar, TopActions } from "@/components/LiftedBar";
import { usePopover } from "@/components/Popover";
import { useSearchParams } from "next/navigation";
import { filterParam, queryWith, type FilterKey } from "@/lib/domain/filterAddress";
import { formatFigure } from "@/lib/domain/format";

/** Small consistent filter controls used by the filterable tables. */

let pushedThisTask = false;

/** A screen's filter, in its address (lib/domain/filterAddress.ts): a link, a bookmark and Back all
 *  land on what it names, and the screen's RememberLastVisit reopens the tab on it, per line. Search
 *  typed letter by letter replaces the history entry; any other pick adds one, so Back undoes it. */
export function useSavedFilter(key: FilterKey, initial = "") {
  const param = filterParam(key);
  const value = useSearchParams().get(param) ?? initial;
  const set = useCallback((next: string) => setAddressParam(param, next, initial), [param, initial]);
  return [value, set] as const;
}

/** Sets one filter word of the address (a report's table names its own, ADR 0107): the address as it is now, not as a
 *  render saw it (Reset sets several in one go); one pick that sets several is one step back, search letters replace. */
export function setAddressParam(param: string, next: string, initial = "") {
  const url = `${window.location.pathname}${queryWith(window.location.search, param, next, initial)}`;
  if (param !== "q" && !pushedThisTask) {
    pushedThisTask = true;
    queueMicrotask(() => { pushedThisTask = false; });
    window.history.pushState(null, "", url);
  } else window.history.replaceState(null, "", url);
}

/** An on/off filter in the address ("1" when on). */
export function useSavedToggle(key: FilterKey) {
  const [raw, set] = useSavedFilter(key);
  return [raw === "1", useCallback((on: boolean) => set(on ? "1" : ""), [set])] as const;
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
  disabled = false,
  maxLength,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** On a phone it shares its line with what follows it in the bar (a few
   *  icons) instead of taking the screen's width. */
  share?: boolean;
  disabled?: boolean;
  maxLength?: number;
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
        disabled={disabled}
        maxLength={maxLength}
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
          disabled={disabled}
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
 * The one filter control: a dropdown whose label sits INSIDE it ("Status: Open"; idle it reads its name alone, no
 * "All" chip: brief part 15),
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
  // A saved value can disappear when the period or data changes. The rows
  // are still filtered, so show that value and leave the clear button available.
  const current = all.find((o) => o.value === value)?.label ?? (value || allLabel);
  return (
    <span className={`filter-chip ${active ? "filter-chip-on" : ""}`} title={title}>
      <HoverSelect value={value} onChange={onChange} options={all} label={label} display={!required && !active && current === allLabel ? label : `${label}: ${current}`} onOpen={onOpen} onActive={onActive} disabled={disabled} />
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

/** On a phone, filters fold behind one "Filters" button that opens them in a sheet from the bottom (#842), so the
 *  date, the search and the table stay in sight; from a small tablet up they show inline in the bar. */
export function PhoneFold({ active, children }: { active: boolean; children: React.ReactNode }) {
  const { open, close, rootProps, triggerProps } = usePopover();
  return (
    <div {...rootProps} className="contents">
      <button
        {...triggerProps}
        // no chip where the page shows no filter at all (a layout that hides every one)
        className="chip-toggle sm:hidden inline-flex items-center gap-1.5 has-[+div:empty]:hidden"
        aria-pressed={open || active}
      >
        <SlidersHorizontal size={13} aria-hidden />Filters{active ? " · on" : ""}
      </button>
      {/* a phone: a sheet from the bottom of the screen (#842); from a small tablet up the filters sit in the bar */}
      <div className={open ? "phone-filters sm:contents" : "max-sm:hidden sm:contents"}>
        {open && (
          <div className="phone-filters-head sm:hidden">
            <b>Filters</b>
            <button type="button" className="btn btn-primary btn-sm" onClick={close}>Done</button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/** The filters a page uses now and then (Beda 09-12: one clean bar): behind one "More filters" chip, with a count of the
 *  ones in use, and with `withExport` the table's export (the page's FilterBar then has exportHere={false}).
 *  Closes on a click outside it or on Escape. */
export function MoreFilters({ active, withExport = false, children }: { active: number; withExport?: boolean; children: React.ReactNode }) {
  const { open, rootProps, triggerProps } = usePopover();
  const [alignEnd, setAlignEnd] = useState(false);
  useEffect(() => {
    if (!open) return;
    const button = triggerProps.ref.current;
    const fit = () => {
      const box = button?.getBoundingClientRect();
      if (box) setAlignEnd(box.left > window.innerWidth - box.right);
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open, triggerProps.ref]);
  return (
    // a phone shows them in its folded "Filters" with the rest (no popover off the screen's edge)
    <div {...rootProps} className="filter-menu relative max-sm:contents">
      <button {...triggerProps} className="chip-toggle inline-flex items-center gap-1.5 whitespace-nowrap max-sm:hidden" aria-pressed={active > 0}>
        <SlidersHorizontal size={13} aria-hidden />Filters{active > 0 && <span className="filter-count">{active}</span>}
      </button>
      <div role="group" aria-label="More filters" className={`menu-panel filter-panel max-sm:contents sm:absolute ${alignEnd ? "sm:right-0" : "sm:left-0"} sm:top-[calc(100%+8px)] sm:z-40 sm:w-[min(21rem,calc(100vw-24px))] sm:flex-col sm:items-stretch sm:gap-3 sm:rounded-xl sm:border sm:bg-surface sm:p-3 sm:text-foreground sm:shadow-xl ${open ? "sm:flex" : "sm:hidden"}`}>
        {children}
        {withExport && <span className="flex items-center gap-2 text-sm"><span className="filter-label">Export the table</span><TableExport /></span>}
      </div>
    </div>
  );
}

/** The one "Clear all" of a screen's filters: the bar's icon, or with `words` a button that says it (an empty state's
 *  "No row matches", a bar of its own such as the Dashboard's). Every filter the screen shows goes back to its first
 *  pick, a table head's sort and filters too. */
export function ResetFilters({ onReset, words, title = "Reset filters" }: { onReset: () => void; words?: string; title?: string }) {
  return (
    <button type="button" onClick={onReset} className="btn btn-ghost btn-sm justify-self-start filter-reset" title={title} aria-label={words ? undefined : title}>
      <FilterX size={13} aria-hidden />{words}
    </button>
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
      {count === total ? `${formatFigure(total)} rows` : <><b className="text-foreground font-semibold">{formatFigure(count)}</b> of {formatFigure(total)} rows</>}
    </span>
  );
  const reset = showReset && hasActive && <ResetFilters onReset={onReset} />;
  if (head || actions) {
    // ONE row: what you are looking at (the view, the search), how it is
    // narrowed, and on the right the count and any action. A phone keeps the
    // view and the search in sight and folds the rest behind "Filters".
    return (
      <LiftedBar className="no-print toolbar toolbar-row">
        {head}
        <PhoneFold active={hasActive}>
          {children}
        </PhoneFold>
        {reset}
        {/* the count and the export of the rows shown end the filters' row; the page's own actions go up beside its title */}
        <span className="toolbar-actions ms-auto flex flex-wrap items-center gap-2">
          {showCount && countText}
          {exportHere && <TableExport rows={exportRows} />}
          {last}
        </span>
        {actions && <TopActions>{actions}</TopActions>}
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
