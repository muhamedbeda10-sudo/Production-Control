"use client";

import type { Calc } from "@/lib/domain/reports/sources";
import { exportCol } from "@/lib/domain/exportCol";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AlertTriangle, Inbox, Maximize2, Minimize2, MoreHorizontal, RotateCw, SearchX } from "lucide-react";
import { EmptyState } from "@/components/primitives";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { Tooltip } from "@/components/Tooltip";
import { SheetButton, SheetProvider, type SheetHandle } from "@/components/SheetHead";
import { FilterSelect } from "@/components/FilterControls";
import { TopActions } from "@/components/LiftedBar";
import { formatFigure } from "@/lib/domain/format";
export { SheetProvider, SheetButton, useSheet, type SheetHandle } from "@/components/SheetHead";

// The pieces every data sheet is built from, so a table reads and behaves
// the same on every page:
//   · TableFrame — the scroll box (header pinned, wide sheets scroll sideways)
//     at the compact row height, with the corner button that enlarges it to
//     fill the window;
//   · Th — a header cell: a short label of two lines at most, its unit, and
//     the full name / explanation in a tooltip; named a column (`col`) of a
//     sheet, it wears the ▾ that sorts and filters the rows like Excel
//     (useSheet / SheetHead.tsx);
//   · GroupBand — the band over the headers that says which columns come from
//     the source, which are typed here and which are calculated;
//   · CellEditor — a cell that looks like text until it is edited, and edits
//     like a spreadsheet (Enter / ↑ ↓ move, Esc cancels);
//   · RowMenu — the row's ⋯ button, the same menu a right-click opens;
//   · useConfirm — a confirmation that names exactly what it changes;
//   · TableEmpty / TableSkeleton / ErrorState — the three states a table has
//     besides its rows;
//   · useRowLimit / MoreRows — a long list drawn a page at a time, all of it
//     when printed;
// Display only: none of it computes, fetches or saves anything on its own.

// ---- row height: compact (36px) everywhere — one height, no switch ----

/** The scroll box around a sheet: the header stays pinned while the rows
 *  scroll, a wide sheet scrolls sideways, rows sit at the compact height.
 *  Handed the table's `sheet` (useSheet), its heads sort and filter the
 *  rows, and it says so when the filters keep no row at all. */
export function TableFrame({ children, className = "", style, sheet, density = "compact", enlarge = true, card = false }: {
  children: ReactNode; className?: string; style?: CSSProperties; sheet?: SheetHandle | null;
  /** The frame is the table's card: the surface, its border and corner (rather than each screen typing them). */
  card?: boolean;
  /** False on a table of a few fixed rows, which has nothing to enlarge. */
  enlarge?: boolean;
  /** `own`: the table keeps its own row height — the trackers', whose dense rows and printed pages are set by hand. */
  density?: "compact" | "own";
}) {
  // enlarged, the frame covers the window (the page behind it stops
  // scrolling); Esc or the same button puts it back in its place
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!max) return;
    const root = document.documentElement;
    root.classList.add("dt-maxed");
    const onKey = (e: KeyboardEvent) => {
      // a menu or popup opened over the table takes its own Esc first
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector('.dt-menu, [role="dialog"]')) setMax(false);
    };
    window.addEventListener("keydown", onKey);
    return () => { root.classList.remove("dt-maxed"); window.removeEventListener("keydown", onKey); };
  }, [max]);
  const label = max ? "Back to the page (Esc)" : "Enlarge the table to fill the window";
  return (
    <SheetProvider sheet={sheet}>
      <div className={`overflow-x-auto erp-scroll dt ${card ? "bg-surface border rounded-card" : ""} ${max ? "dt-max-on" : ""} ${className}`} data-density={density} style={style}>
        {enlarge && <div className="dt-max no-print">
          <button type="button" onClick={() => setMax((v) => !v)} title={label} aria-label={label} aria-pressed={max}>
            {max ? <Minimize2 size={13} aria-hidden /> : <Maximize2 size={13} aria-hidden />}
          </button>
        </div>}
        {children}
        {sheet?.emptied && <SheetEmpty sheet={sheet} />}
        {/* the table's saved views (ADR 0115, kept as data through the API): one pick beside the page's actions */}
        {sheet && sheet.views.length > 0 && <TopActions>
          <FilterSelect label={sheet.viewLabel} allLabel="As it comes" value={sheet.view} onChange={sheet.pickView} options={sheet.views.map((v) => ({ value: v, label: v }))} />
        </TopActions>}
      </div>
    </SheetProvider>
  );
}

/** Rows exist, but the heads' filters keep none: say so, with the way out. */
export function SheetEmpty({ sheet }: { sheet: SheetHandle }) {
  return (
    <TableEmpty
      filtered
      title="No rows match the column filters"
      hint="Every row is hidden by a filter on a column head."
      onClear={sheet.clear}
    />
  );
}

// ---- headers ----

/** Where a column's figures come from. Shown as a coloured hairline over its
 *  header and named in the GroupBand. */
export type ColGroup = "source" | "input" | "computed";
export const COL_GROUP_LABEL: Record<ColGroup, string> = {
  source: "From the sheet",
  input: "Typed here",
  computed: "Calculated",
};

/**
 * One header cell. `label` is what fits (two lines at most); `full` is the
 * column's whole name, shown in the tooltip along with `hint`. A unit sits
 * after the label in lower case — "Weight kg", not "WEIGHT(KG)". `col`
 * names the column in the table's sheet (useSheet): the head then carries
 * the ▾ that sorts and filters the rows.
 */
export function Th({
  label, full, unit, hint, group, num = false, center = false, className = "", style, colSpan, rowSpan, col, calc,
}: {
  label: ReactNode;
  col?: string;
  /** How the column derives from other columns of its row, by their `col` (#890): the Excel icon writes it as a formula. */
  calc?: Calc;
  full?: string;
  unit?: string;
  hint?: ReactNode;
  group?: ColGroup;
  num?: boolean;
  center?: boolean;
  className?: string;
  style?: CSSProperties;
  colSpan?: number;
  rowSpan?: number;
}) {
  const tip = full || hint || group ? (
    <span className="block max-w-[18rem]">
      {full && <span className="block font-semibold">{full}{unit ? ` (${unit})` : ""}</span>}
      {hint && <span className="block mt-0.5">{hint}</span>}
      {group && <span className="block mt-0.5 opacity-75">{COL_GROUP_LABEL[group]}</span>}
    </span>
  ) : null;
  const inner = (
    <span className="dt-th-label" tabIndex={tip ? 0 : undefined}>
      {label}
      {unit && <span className="dt-unit">{unit}</span>}
      {hint && <span className="dt-hint" aria-hidden>?</span>}
    </span>
  );
  const name = full ?? (typeof label === "string" ? label : undefined);
  return (
    <th
      scope="col"
      data-col={col}
      data-calc={calc ? exportCol(col ?? "", calc)["data-calc"] : undefined}
      data-group={group}
      colSpan={colSpan}
      rowSpan={rowSpan}
      aria-label={name}
      className={`dt-th px-2 ${num ? "num" : center ? "text-center" : "text-left"} ${className}`}
      style={style}
    >
      {tip ? <Tooltip content={tip} side="bottom">{inner}</Tooltip> : inner}
      {col && <SheetButton col={col} name={name ?? col} />}
    </th>
  );
}

/** A plain head with its column's sort and filter (Beda 15-12: every table filters from its column heads) — for a
 *  table whose heads need no tooltip card or unit (Th has those). */
export function ColTh({ col, name, className, title, calc }: { col: string; name: string; className?: string; title?: string; calc?: Calc }) {
  return <th scope="col" className={className} title={title} {...exportCol(col, calc)}>{name}<SheetButton col={col} name={name} /></th>;
}

// ---- an editable cell ----

/**
 * A cell that reads as plain text and edits in place. A hairline shows on
 * hover, a brand outline while editing. Enter saves and moves down (Shift+Enter
 * up), ↑ ↓ do the same without the Enter, Tab moves along the row, Escape puts
 * the value back. `col` names the column so the keys find the cell above or
 * below. What saving does is the caller's: onCommit gets the trimmed text.
 */
export function CellEditor({
  value, onCommit, col, type = "number", step, min, placeholder = "—", title, ariaLabel, disabled, list, className = "", inputMode, warn = false,
}: {
  value: string;
  onCommit: (v: string) => void;
  col: string;
  type?: "number" | "text";
  step?: string;
  min?: string;
  placeholder?: string;
  title?: string;
  ariaLabel?: string;
  disabled?: boolean;
  list?: string;
  className?: string;
  inputMode?: "decimal" | "numeric" | "text";
  warn?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [prev, setPrev] = useState(value);
  if (prev !== value) { setPrev(value); setDraft(value); }
  const cancelled = useRef(false);

  const commit = () => {
    if (cancelled.current) { cancelled.current = false; return; }
    if (draft.trim() !== value.trim()) onCommit(draft.trim());
  };
  const move = (el: HTMLInputElement, dir: -1 | 1) => {
    const table = el.closest("table");
    const cells = table ? Array.from(table.querySelectorAll<HTMLInputElement>(`input[data-edit-col="${col}"]:not(:disabled)`)) : [];
    const next = cells[cells.indexOf(el) + dir];
    if (next) { next.focus(); next.select(); } else el.blur();
  };
  return (
    <input
      type={type}
      step={step}
      min={min}
      inputMode={inputMode ?? (type === "number" ? "decimal" : undefined)}
      value={draft}
      disabled={disabled}
      list={list}
      data-edit-col={col}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        const el = e.currentTarget;
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelled.current = true; setDraft(value); el.blur(); }
        else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); move(el, e.shiftKey ? -1 : 1); }
        else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); move(el, e.key === "ArrowUp" ? -1 : 1); }
      }}
      placeholder={placeholder}
      title={title}
      aria-label={ariaLabel ?? title}
      className={`cell-edit ${warn ? "cell-edit-warn" : ""} ${type === "number" ? "text-right tabnum ltr" : ""} ${className}`}
    />
  );
}

// ---- the row's actions ----

/** Where a row's ⋯ opens its menu: under the button, as a right-click would at the pointer. */
type MenuAnchor = { preventDefault: () => void; clientX: number; clientY: number; target: HTMLButtonElement };

/** The ⋯ of a row: opens the row's menu under itself — the keyboard's way in,
 *  and a phone's. For a table that keeps one menu for all its rows; a row
 *  that is a component of its own takes `useRowMenu`. */
export function RowMenuButton({ label, expanded, onOpen, className = "" }: { label: string; expanded: boolean; onOpen: (at: MenuAnchor) => void; className?: string }) {
  return (
    <button
      type="button"
      className={`icon-btn ${className}`}
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={expanded}
      title={`${label} (or right-click the row)`}
      onClick={(e) => {
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        onOpen({ preventDefault() {}, clientX: r.right - 224, clientY: r.bottom + 4, target: e.currentTarget });
      }}
    >
      <MoreHorizontal size={15} aria-hidden />
    </button>
  );
}

/**
 * A row's actions, two ways in: the ⋯ `button` (visible, and reachable from
 * the keyboard) and a right-click anywhere on the row (`onContextMenu` on the
 * <tr>). Both open the same entries. Render `menu` once, anywhere.
 */
export function useRowMenu(entries: () => MenuEntry[], label: string) {
  const m = useContextMenu<null>();
  const button = <RowMenuButton label={label} expanded={!!m.menu} onOpen={(at) => m.open(at, null)} />;
  const onContextMenu = (e: ReactMouseEvent) => {
    // a right-click in a field keeps the browser's own menu (paste, spelling)
    if ((e.target as HTMLElement).closest("input, textarea, select, a")) return;
    m.open(e, null);
  };
  const menu = m.menu ? <ContextMenu x={m.menu.x} y={m.menu.y} entries={entries()} onClose={m.close} /> : null;
  return { button, onContextMenu, menu };
}

// The confirm and ask dialogs moved to components/dialogs.tsx; kept here for older imports.
export { ConfirmDialog, useAsk, useConfirm, type AskField, type AskRequest, type ConfirmRequest } from "@/components/dialogs";

// ---- the states besides rows ----

/** Nothing to show: say why, and what to do about it. */
export function TableEmpty({ title, hint, action, filtered = false, onClear, framed = false }: {
  title: ReactNode; hint?: ReactNode; action?: ReactNode; filtered?: boolean;
  /** The filters' way out: the one "Clear the filters" button. */
  onClear?: () => void;
  /** Alone on the page, not in a table: in a card of its own. */
  framed?: boolean;
}) {
  return (
    <div role="status" className={`dt-note ${framed ? "bg-surface border rounded-card" : ""}`}>
      <EmptyState icon={filtered ? SearchX : Inbox} title={title} hint={hint}
        action={action ?? (onClear && <button type="button" className="btn btn-sm btn-secondary" onClick={onClear}>Clear the filters</button>)} />
      {filtered && <span className="sr-only">Filters are hiding rows.</span>}
    </div>
  );
}

/** The row a table draws in place of its rows: a TableEmpty across every column. */
export function EmptyRow({ span, children }: { span: number; children: ReactNode }) {
  return <tr><td colSpan={span} className="p-0">{children}</td></tr>;
}

export { TableSkeleton } from "@/components/TableSkeleton";

/** Something failed: say so plainly and offer the retry. */
export function ErrorState({ title = "This page could not load", detail, onRetry }: { title?: string; detail?: ReactNode; onRetry?: () => void }) {
  return (
    <div className="dt-state" role="alert">
      <AlertTriangle size={22} className="text-bad-fg" aria-hidden />
      <p className="font-semibold">{title}</p>
      {detail && <p className="text-sm text-muted max-w-xl">{detail}</p>}
      {onRetry && (
        <button type="button" className="btn btn-sm btn-secondary mt-1" onClick={onRetry}>
          <RotateCw size={14} aria-hidden />Try again
        </button>
      )}
    </div>
  );
}

// ---- a long list, a page at a time ----

/** The first `step` rows of a long list, and `more()` for the next page —
 *  thousands of rows drawn at once make a page slow to open and to filter.
 *  What was opened stays open through a filter or a refresh (a row removed
 *  does not fold the list back); printing draws every row. Show the rest
 *  with MoreRows under the table. */
export function useRowLimit<T>(rows: readonly T[], step = 200) {
  const [n, setN] = useState(step);
  useEffect(() => {
    // the browser prints what is drawn: every row before the print dialog
    // reads the page, and back to the page the person had after it
    let kept: number | null = null;
    const all = () => flushSync(() => setN((v) => { kept = v; return Infinity; }));
    const back = () => { if (kept !== null) { const v = kept; kept = null; setN(v); } };
    window.addEventListener("beforeprint", all);
    window.addEventListener("afterprint", back);
    return () => { window.removeEventListener("beforeprint", all); window.removeEventListener("afterprint", back); };
  }, []);
  return {
    shown: n >= rows.length ? rows : rows.slice(0, n),
    total: rows.length,
    step,
    more: () => setN((v) => v + step),
    all: () => setN(Infinity),
  };
}

export type RowLimit<T> = ReturnType<typeof useRowLimit<T>>;

/** Under a table cut by useRowLimit: how many rows are shown, and the way to the rest. */
export function MoreRows({ limit, noun = "rows" }: { limit: RowLimit<unknown>; noun?: string }) {
  const left = limit.total - limit.shown.length;
  if (left <= 0) return null;
  return (
    <div className="more-rows no-print">
      <span className="text-muted tabnum">{formatFigure(limit.shown.length)} of {formatFigure(limit.total)} {noun} shown</span>
      <button type="button" className="btn btn-sm btn-secondary" onClick={limit.more}>Show {formatFigure(Math.min(left, limit.step))} more</button>
      <button type="button" className="btn btn-sm btn-ghost" onClick={limit.all}>Show all</button>
    </div>
  );
}
