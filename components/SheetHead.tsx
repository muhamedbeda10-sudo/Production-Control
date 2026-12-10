"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown01, ArrowDownAZ, ArrowUp10, ArrowUpZA, CalendarArrowDown, CalendarArrowUp, ChevronDown, Filter, FilterX, Search } from "lucide-react";
import { trapTab } from "@/components/Modal";
import {
  applySheet, columnKind, EMPTY_SHEET, isSheetActive, isSheetFiltered, optionLabel, optionMatches, sheetOptions, SORT_WORDS, withFilter, withSort,
  type ColKind, type SheetCols, type SheetState, type SortDir,
} from "@/lib/domain/sheet";

// A sheet's column heads behave like a spreadsheet's (Excel's AutoFilter):
// the ▾ on a head opens its list — sort the rows either way, tick the
// values to keep, search the list — and the head wears what it does (an
// arrow for the sort, a funnel for a filter). A table opts in with
//   const sheet = useSheet(rows, { mo: (r) => r.mo, qty: (r) => r.qty });
// then draws `sheet.rows` and hands the sheet to its TableFrame (or wraps
// the table in SheetProvider) and names each head's column: <Th col="mo" />.
// The arithmetic (what a cell is worth, which rows stay) is lib/domain/sheet.

export interface SheetCtx {
  state: SheetState;
  has: (col: string) => boolean;
  options: (col: string) => { text: string; count: number }[];
  kind: (col: string) => ColKind;
  setSort: (col: string, dir: SortDir | null) => void;
  setFilter: (col: string, kept: readonly string[] | null) => void;
  clear: () => void;
}

/** What a TableFrame needs of a sheet: its context, and whether its filters hide every row. */
export interface SheetHandle {
  ctx: SheetCtx;
  /** Rows exist, but the filters keep none of them. */
  emptied: boolean;
  /** A sort or a filter is on. */
  active: boolean;
  /** A filter is on. */
  filtered: boolean;
  clear: () => void;
}

export interface Sheet<T> extends SheetHandle {
  /** The rows to draw: filtered, then sorted. */
  rows: T[];
  /** The rows as they came. */
  all: readonly T[];
  state: SheetState;
}

const SheetContext = createContext<SheetCtx | null>(null);

/** The sheet's state for a table's rows: `rows` to draw, and the context
 *  its heads read. `cols` names each column the heads may sort or filter
 *  by, with how a row's cell is read; keep it outside the component (or in
 *  a useMemo) so the lists are not rebuilt on every render. */
export function useSheet<T>(all: readonly T[], cols: SheetCols<T>): Sheet<T> {
  const [state, setState] = useState<SheetState>(EMPTY_SHEET);
  const active = isSheetActive(state);
  // idle (the usual state), the rows as they came — no pass, no copy
  const rows = useMemo(() => (active ? applySheet(all, cols, state) : (all as T[])), [all, cols, state, active]);
  const clear = useCallback(() => setState(EMPTY_SHEET), []);
  // the rows and getters are read through a ref, so the context (and with
  // it every head's ▾) changes only with the state, not with each keystroke
  // in a page's own search that hands new rows in
  const data = useRef({ all, cols });
  useLayoutEffect(() => { data.current = { all, cols }; }, [all, cols]);
  const ctx = useMemo<SheetCtx>(() => ({
    state,
    has: (col) => col in data.current.cols,
    options: (col) => sheetOptions(data.current.all, data.current.cols, state, col),
    kind: (col) => columnKind(data.current.all, data.current.cols, col),
    setSort: (col, dir) => setState((s) => withSort(s, col, dir)),
    // the list lifts the filter itself when every value is ticked
    setFilter: (col, kept) => setState((s) => withFilter(s, col, kept)),
    clear,
  }), [state, clear]);
  const filtered = isSheetFiltered(state);
  return { rows, all, state, ctx, active, filtered, emptied: filtered && all.length > 0 && rows.length === 0, clear };
}

/** Puts a sheet's context around a table whose heads carry `col`. TableFrame
 *  does this itself when handed the sheet; this is for a table outside one. */
export function SheetProvider({ sheet, children }: { sheet: SheetHandle | null | undefined; children: ReactNode }) {
  if (!sheet) return <>{children}</>;
  return <SheetContext.Provider value={sheet.ctx}>{children}</SheetContext.Provider>;
}

export const useSheetCtx = () => useContext(SheetContext);

/** The ▾ on a column head: opens the column's list. Draws nothing outside a
 *  sheet, or for a column the sheet does not know — so a head can always
 *  name its column. `name` is the column's full name, for the list's title
 *  and the button's spoken label. */
export function SheetButton({ col, name }: { col: string; name: string }) {
  const ctx = useSheetCtx();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (!ctx || !ctx.has(col)) return null;
  const sorted = ctx.state.sort?.col === col ? ctx.state.sort.dir : null;
  const filtered = col in ctx.state.filters;
  const words = [sorted && (sorted === "asc" ? "sorted ascending" : "sorted descending"), filtered && "filtered"].filter(Boolean).join(", ");
  return (
    <>
      <button
        ref={button}
        type="button"
        className="dt-sort no-print"
        data-on={sorted || filtered ? "" : undefined}
        aria-label={`Sort or filter ${name}${words ? ` (${words})` : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Sort or filter ${name}`}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      >
        {filtered ? <Filter size={11} aria-hidden /> : sorted === "asc" ? <ArrowUp10 size={12} aria-hidden /> : sorted === "desc" ? <ArrowDown01 size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />}
      </button>
      {open && <SheetMenu col={col} name={name} ctx={ctx} anchor={button} onClose={() => { setOpen(false); button.current?.focus({ preventScroll: true }); }} />}
    </>
  );
}

const MENU_W = 248;
const EDGE = 6;

/** The column's list: the two sorts, the filter's clearing, a search, and
 *  the values to keep. Ticks are gathered and applied on OK (Enter), a sort
 *  applies at once. Drawn on the body so the table's scroll box never clips
 *  it; closes on Escape, a click elsewhere, a scroll of the page or a resize. */
function SheetMenu({ col, name, ctx, anchor, onClose }: { col: string; name: string; ctx: SheetCtx; anchor: React.RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const options = useMemo(() => ctx.options(col), [ctx, col]);
  const kind = useMemo(() => ctx.kind(col), [ctx, col]);
  const current = ctx.state.filters[col];
  const sorted = ctx.state.sort?.col === col ? ctx.state.sort.dir : null;
  const [q, setQ] = useState("");
  const [kept, setKept] = useState<Set<string>>(() => new Set(current ?? options.map((o) => o.text)));
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const shown = useMemo(() => options.filter((o) => optionMatches(optionLabel(o.text), q)), [options, q]);
  const allShownOn = shown.length > 0 && shown.every((o) => kept.has(o.text));
  const someShownOn = shown.some((o) => kept.has(o.text));

  // under the ▾, kept on screen: from the right edge where the head sits
  // right of the middle, up over it near the bottom
  useLayoutEffect(() => {
    const a = anchor.current?.getBoundingClientRect();
    const h = box.current?.getBoundingClientRect().height ?? 0;
    if (!a) return;
    const left = Math.max(EDGE, Math.min(a.right - MENU_W, window.innerWidth - MENU_W - EDGE));
    const below = a.bottom + 4;
    const top = below + h > window.innerHeight - EDGE && a.top - h - 4 > EDGE ? a.top - h - 4 : Math.max(EDGE, Math.min(below, window.innerHeight - h - EDGE));
    setPos({ left, top });
  }, [anchor, shown.length]);

  useEffect(() => { search.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    const openedAt = Date.now();
    // the Escape is the menu's alone: a Modal under it listens on the same
    // window, so every later listener is stopped, not only the lower ones
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); onClose(); } };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (box.current && !box.current.contains(t) && !anchor.current?.contains(t)) onClose();
    };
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

  const sort = (dir: SortDir) => { ctx.setSort(col, sorted === dir ? null : dir); onClose(); };
  const apply = () => {
    if (!kept.size) return;
    ctx.setFilter(col, options.every((o) => kept.has(o.text)) ? null : [...kept]);
    onClose();
  };
  const clearFilter = () => { ctx.setFilter(col, null); onClose(); };
  const tick = (text: string, on: boolean) => setKept((prev) => { const next = new Set(prev); if (on) next.add(text); else next.delete(text); return next; });
  const tickShown = (on: boolean) => setKept((prev) => { const next = new Set(prev); for (const o of shown) { if (on) next.add(o.text); else next.delete(o.text); } return next; });
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); apply(); }
    trapTab(e.nativeEvent, box.current);
  };

  const sortWords = SORT_WORDS[kind];
  const Asc = kind === "number" ? ArrowUp10 : kind === "date" ? CalendarArrowUp : ArrowDownAZ;
  const Desc = kind === "number" ? ArrowDown01 : kind === "date" ? CalendarArrowDown : ArrowUpZA;

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={`Sort or filter ${name}`}
      className="dt-menu menu-panel animate-[drawerfade_0.14s_ease-out] fixed z-[100] rounded-xl border bg-surface shadow-xl no-print"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width: MENU_W }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="dt-menu-head" title={name}>{name}</div>
      <button type="button" className="dt-menu-row" aria-pressed={sorted === "asc"} onClick={() => sort("asc")}>
        <Asc size={14} aria-hidden />{sortWords.asc}
      </button>
      <button type="button" className="dt-menu-row" aria-pressed={sorted === "desc"} onClick={() => sort("desc")}>
        <Desc size={14} aria-hidden />{sortWords.desc}
      </button>
      <button type="button" className="dt-menu-row" disabled={!current} onClick={clearFilter}>
        <FilterX size={14} aria-hidden />Clear filter
      </button>
      <div className="dt-menu-sep" />
      <label className="dt-menu-search">
        <Search size={13} aria-hidden />
        <input ref={search} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label={`Search the values of ${name}`} autoComplete="off" />
      </label>
      <div className="dt-menu-list" role="group" aria-label={`Values of ${name}`}>
        {shown.length === 0 ? (
          <p className="dt-menu-none">No values match.</p>
        ) : (
          <>
            <label className="dt-menu-opt font-semibold">
              <input type="checkbox" checked={allShownOn} ref={(el) => { if (el) el.indeterminate = !allShownOn && someShownOn; }} onChange={(e) => tickShown(e.target.checked)} />
              <span className="truncate">{q.trim() ? "(Select all search results)" : "(Select all)"}</span>
              <span className="dt-menu-count">{shown.length}</span>
            </label>
            {shown.map((o) => (
              <label key={o.text} className={`dt-menu-opt ${o.text === "" ? "text-muted" : ""}`}>
                <input type="checkbox" checked={kept.has(o.text)} onChange={(e) => tick(o.text, e.target.checked)} />
                <span className="truncate" title={optionLabel(o.text)}>{optionLabel(o.text)}</span>
                <span className="dt-menu-count">{o.count}</span>
              </label>
            ))}
          </>
        )}
      </div>
      <div className="dt-menu-foot">
        <button type="button" className="btn btn-primary btn-sm" disabled={!kept.size} onClick={apply}>OK</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
      </div>
    </div>,
    document.body
  );
}
