"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactElement } from "react";
import { useMedia, ContextMenu, type MenuEntry } from "hadi-ui";
import { useUnsaved } from "@/components/useUnsaved";
import { stepRow } from "@/lib/domain/rowPick";

// A records table worked as in Excel (#931, Beda 16-12) over Hadi's own table: a press on a row makes it the current one
// and opens its photo, a double press edits it, a right press opens its menu (over the ticked rows when it is one of
// them), and the keys work on the ticked rows, else on the current one. The ticks, the cells' own arrows and the copy
// are the table's. Each row says its key in its first cell (`RowKey`).

/** The key of its row, where the table's own row does not say it. */
export const RowKey = ({ id }: { id: number }) => <i data-row-key={id} hidden />;

const OWN = "a, button, input, select, textarea, label, [contenteditable]";
const keyOf = (el: Element | null) => Number(el?.closest("tr[data-row]")?.querySelector("[data-row-key]")?.getAttribute("data-row-key") ?? NaN);
/** A dialog, a menu or a list of choices is open over the page. */
/** In the assistant beside the page: its keys and what is pasted there are not the table's. */
const beside = (el: Element | null) => !!el?.closest(".hd-assistant");
const overlay = () => [...document.querySelectorAll(".hd-dialog, .hd-menu, [data-radix-popper-content-wrapper]")].some((el) => el.getClientRects().length > 0);

/** Rows copied in Excel and pasted anywhere outside a field: `add` takes their text. */
export function usePastedRows(on: boolean, add: (text: string) => void) {
  const live = useRef(add);
  useEffect(() => { live.current = add; });
  useEffect(() => {
    if (!on) return;
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target instanceof Element ? e.target : null, text = e.clipboardData?.getData("text/plain") ?? "";
      if (el?.closest("input, textarea, [contenteditable]") || !text.includes("	") || beside(el) || overlay()) return;
      e.preventDefault();
      live.current(text);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [on]);
}

export interface RowWork<T> {
  current: number | null; onOpen: (row: T) => void; onEdit?: (row: T) => void; /** E on several ticked rows; without it E asks for one row. */ onEditMany?: (rows: T[]) => void; onVoid?: (rows: T[]) => void; onUndo?: () => void; onDuplicate?: (rows: T[]) => void;
  /** ← →: the photo before or after. */ onStep?: (dir: -1 | 1) => void; menu: (rows: T[]) => MenuEntry[]; keys?: Record<string, () => void>;
}

export function useRowWork<T extends { id: number }>(rows: readonly T[], work: RowWork<T>) {
  const phone = useMedia("(max-width: 640px)");
  const [items, setItems] = useState<MenuEntry[]>([]), box = useRef<HTMLDivElement>(null), moved = useRef(false), pressed = useRef<{ id: number; at: number } | null>(null);
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  // the rows ticked, as the table's own bar says them
  const ticked = useRef<T[]>([]);
  const live = useRef({ work, byId, rows });
  useEffect(() => { live.current = { work, byId, rows }; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target instanceof Element ? e.target : null;
      const { work, byId, rows } = live.current, inside = !!at && !!box.current?.contains(at);
      // right after a tick the row's own box holds the focus: the letters still work on the ticked rows
      const onTick = inside && !!at.closest('input[type="checkbox"]');
      if (e.defaultPrevented || (!onTick && at?.closest("input, select, textarea, [contenteditable]")) || beside(at) || overlay()) return;
      const focused = inside ? byId.get(keyOf(at)) : undefined, cur = focused ?? (work.current === null ? undefined : byId.get(work.current));
      const chosen = ticked.current.length ? ticked.current : cur ? [cur] : [], mod = e.ctrlKey || e.metaKey, key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const step = (dir: -1 | 1) => { const id = stepRow({ picked: [], anchor: work.current }, rows.map((r) => r.id), dir), row = id === null ? undefined : byId.get(id); if (row) work.onOpen(row); };
      let done = true;
      // inside the table the arrows move over its cells, as the table does by itself
      if (key === "ArrowDown" && !inside) step(1);
      else if (key === "ArrowUp" && !inside) step(-1);
      else if ((key === "ArrowLeft" || key === "ArrowRight") && !inside && !mod && !e.shiftKey && work.onStep) work.onStep(key === "ArrowRight" ? 1 : -1);
      else if (mod && key === "z" && work.onUndo) work.onUndo();
      else if (mod && key === "d" && work.onDuplicate && chosen.length) work.onDuplicate(chosen);
      else if (mod || e.altKey || (at?.closest(OWN) && !onTick)) done = false;
      else if (key === "e" && ticked.current.length > 1) work.onEditMany?.(ticked.current);
      else if (key === "e" && chosen.length && work.onEdit) work.onEdit(chosen[0]);
      else if (key === "Delete" && chosen.length && work.onVoid) work.onVoid(chosen);
      else if (work.keys?.[key]) work.keys[key]();
      else done = false;
      if (done) e.preventDefault();
    };
    // a row is open: ← → go to the photo before or after, also when the table's own cursor stands in it
    const onSide = (e: KeyboardEvent) => {
      const { work } = live.current, at = e.target instanceof Element ? e.target : null;
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || work.current === null || !work.onStep) return;
      if (!at || !box.current?.contains(at) || at.closest("input, select, textarea, [contenteditable]") || overlay()) return;
      e.preventDefault(); e.stopPropagation();
      work.onStep(e.key === "ArrowRight" ? 1 : -1);
    };
    // the first press opens the photo and the table narrows, so the second may land on another row, or on its button: a
    // double press is about the row pressed first, wherever the second one lands (a third press soon after does nothing)
    const first = () => (pressed.current && Date.now() - pressed.current.at < 700 ? live.current.byId.get(pressed.current.id) : undefined);
    const onSecond = (e: MouseEvent) => { if (e.detail > 1 && first()) { pressed.current!.at = Date.now(); e.preventDefault(); e.stopPropagation(); } };
    const onDouble = () => { const row = first(); if (row && live.current.work.onEdit && !overlay()) { window.getSelection()?.removeAllRanges(); live.current.work.onEdit(row); } };
    document.addEventListener("click", onSecond, true);
    document.addEventListener("dblclick", onDouble);
    document.addEventListener("keydown", onSide, true);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", onSecond, true); document.removeEventListener("dblclick", onDouble); document.removeEventListener("keydown", onSide, true); document.removeEventListener("keydown", onKey); };
  }, []);

  const rowAt = (e: ReactMouseEvent) => (e.target instanceof Element ? byId.get(keyOf(e.target)) : undefined);
  const own = (e: ReactMouseEvent) => e.target instanceof Element && !!e.target.closest(OWN);
  /** The table inside its right press's menu. */
  const wrap = (table: ReactElement) => (
    <ContextMenu items={items}>
      <div ref={box} className="new-list"
        // the table's cursor moved up or down with the keys takes the open row, and its photo, along
        onKeyDownCapture={(e) => { moved.current = e.key === "ArrowUp" || e.key === "ArrowDown"; }}
        onPointerDownCapture={() => { moved.current = false; }}
        onFocus={(e) => { const r = moved.current && work.current !== null ? byId.get(keyOf(e.target)) : undefined; if (r && r.id !== work.current) work.onOpen(r); }}
        onClick={(e) => { const r = rowAt(e); if (!r || own(e)) { pressed.current = null; return; } pressed.current = { id: r.id, at: Date.now() }; work.onOpen(r); }}
        onContextMenuCapture={(e) => {
          const r = rowAt(e);
          // off the rows the browser's own menu opens
          if (!r) { e.stopPropagation(); return; }
          const over = ticked.current.some((x) => x.id === r.id) ? ticked.current : [r];
          setItems(work.menu(over));
        }}>{table}</div>
    </ContextMenu>
  );
  return { wrap, ticked, /** On a phone a row is a card, opened by its own button. */ opens: phone ? work.onOpen : undefined };
}

// what is being typed under a table, by its day: kept while the person looks at another view, day or order
const kept = new Map<string, unknown[]>();
/** The rows typed and not saved yet. They come back with their view; only leaving the application asks first. */
export function useTyped<T>(key: string): [T[], (next: T[] | ((was: T[]) => T[])) => void] {
  const [rows, setRows] = useState<T[]>(() => (kept.get(key) as T[] | undefined) ?? []);
  useEffect(() => { if (rows.length) kept.set(key, rows); else kept.delete(key); }, [key, rows]);
  useUnsaved(rows.length > 0 && "The rows typed here");
  return [rows, setRows];
}

/** Tells the page which rows are ticked while the table's own bar shows. */
export function Ticked<T>({ rows, into: intoRef }: { rows: T[]; into: { current: T[] } }) {
  useEffect(() => { intoRef.current = rows; return () => { intoRef.current = []; }; }, [rows, intoRef]);
  return null;
}
