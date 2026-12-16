"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { NO_PICK, pickRow, pickedShown, stepRow, type RowPick } from "@/lib/domain/rowPick";

// A list table's rows worked as in Excel (#931, Beda 16-12), the same on every Log page: a click picks a row (and opens
// what it came from, its paper), Ctrl / ⌘ + click adds a row, Shift + click a run; a double click edits it; a right
// click opens its menu over the rows picked (edit, void, history…); the keys: ↑ ↓ the row, ← → the paper, E edit,
// Delete void, Ctrl + Z undo, and the page's own (N, R…). The picking rule is lib/domain/rowPick.ts.

/** A key the page answers while no field, menu or dialog has it: its key (lower case) and what it does. */
export type RowKeys = Record<string, () => void>;

export interface RowPickOptions<T> {
  /** A plain click on a row (and ↑ ↓ onto it): open what it came from. */
  onOpen?: (row: T) => void;
  /** A double click, or E: edit it. */
  onEdit?: (row: T) => void;
  /** Delete: void the rows picked. */
  onVoid?: (rows: T[]) => void;
  /** Ctrl / ⌘ + Z: undo the last change made here. */
  onUndo?: () => void;
  /** Ctrl / ⌘ + D: the rows picked again as new rows (#941). */
  onDuplicate?: (rows: T[]) => void;
  /** ← →: the paper before or after. */
  onPaper?: (dir: -1 | 1) => void;
  /** The right click's entries for the rows picked. */
  menu?: (rows: T[]) => MenuEntry[];
  /** The page's own keys. */
  keys?: RowKeys;
  /** The rows a paper opened beside the table recorded (Beda 16-12): picked by themselves each time another paper
   *  opens, so a right click works on them all and the foot sums them. `key` = the paper open. */
  follow?: { key: number | null; ids: readonly number[] };
}

/** A field, a link or a control takes its own clicks and keys. */
const OWN = "a, button, input, select, textarea, label, [contenteditable], [data-own-click]";
export const ownTarget = (t: EventTarget | null) => t instanceof Element && !!t.closest(OWN);
/** A dialog or a menu open over the page has the keys. */
export const overlayOpen = () => [...document.querySelectorAll('[aria-modal="true"], [role="menu"], [role="listbox"]')].some((el) => el.getClientRects().length > 0); // a closed list stays in the page, hidden

export function useRowPick<T extends { id: number }>(rows: readonly T[], o: RowPickOptions<T>) {
  const [pick, setPick] = useState<RowPick>(NO_PICK);
  const order = useMemo(() => rows.map((r) => r.id), [rows]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const picked = useMemo(() => pickedShown(pick, order).map((id) => byId.get(id)!), [pick, order, byId]);
  // another paper opened: its rows are the ones picked (set while rendering, as React adjusts state to a prop)
  const [followed, setFollowed] = useState<number | null>(null);
  if (o.follow && o.follow.key !== followed) {
    setFollowed(o.follow.key);
    const ids = o.follow.ids;
    if (o.follow.key !== null && ids.length) setPick({ picked: ids, anchor: pick.anchor !== null && ids.includes(pick.anchor) ? pick.anchor : ids[0], auto: true });
  }
  const m = useContextMenu<null>();
  // the latest options for the key listener, set after each render (the listener is added once)
  const live = useRef({ o, order, byId, pick, picked });
  useEffect(() => { live.current = { o, order, byId, pick, picked }; });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || ownTarget(e.target) || overlayOpen()) return;
      const { o, order, byId, pick, picked } = live.current;
      const mod = e.ctrlKey || e.metaKey, key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const go = (dir: -1 | 1) => {
        const id = stepRow(pick, order, dir);
        if (id === null) return;
        setPick(pickRow(pick, order, id, { run: e.shiftKey }));
        const row = byId.get(id);
        if (row && !e.shiftKey) o.onOpen?.(row);
        document.querySelector<HTMLElement>(`tr[data-row-id="${id}"]`)?.scrollIntoView({ block: "nearest" });
      };
      // the rows a paper picked by itself: the keys work on the row clicked, the menu on them all
      const keyed = pick.auto && pick.anchor !== null && byId.has(pick.anchor) ? [byId.get(pick.anchor)!] : picked;
      let done = true;
      if (key === "ArrowDown") go(1);
      else if (key === "ArrowUp") go(-1);
      // Ctrl / Shift + ← → are the Log's tabs and days (components/LogTabs.tsx)
      else if (key === "ArrowRight" && o.onPaper && !mod && !e.shiftKey) o.onPaper(1);
      else if (key === "ArrowLeft" && o.onPaper && !mod && !e.shiftKey) o.onPaper(-1);
      else if (mod && key === "z" && o.onUndo) o.onUndo();
      else if (mod && key === "d" && o.onDuplicate && keyed.length) o.onDuplicate(keyed);
      else if (mod && key === "a") setPick({ picked: order, anchor: order[0] ?? null });
      else if (key === "Escape" && pick.picked.length) setPick(NO_PICK);
      else if (mod || e.altKey) done = false;
      else if ((key === "e" || key === "Enter") && keyed.length === 1 && o.onEdit) o.onEdit(keyed[0]);
      else if ((key === "Delete" || key === "Backspace") && keyed.length && o.onVoid) o.onVoid(keyed);
      else if (o.keys?.[key]) o.keys[key]();
      else done = false;
      if (done) e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  /** What a row's <tr> takes: its id, its picked look and the mouse. */
  const rowProps = (row: T) => {
    const on = pick.picked.includes(row.id);
    return {
      "data-row-id": row.id,
      "aria-selected": on,
      className: [on && "row-picked", pick.anchor === row.id && "row-current"].filter(Boolean).join(" "),
      onClick: (e: ReactMouseEvent) => {
        if (ownTarget(e.target)) return;
        const add = e.ctrlKey || e.metaKey, run = e.shiftKey;
        if (run) window.getSelection()?.removeAllRanges();
        setPick(pickRow(pick, order, row.id, { add, run }));
        if (!add && !run) o.onOpen?.(row);
      },
      onDoubleClick: (e: ReactMouseEvent) => {
        if (ownTarget(e.target) || !o.onEdit) return;
        window.getSelection()?.removeAllRanges();
        o.onEdit(row);
      },
      onContextMenu: (e: ReactMouseEvent) => {
        if (!o.menu || ownTarget(e.target)) return;
        if (!pick.picked.includes(row.id)) setPick(pickRow(pick, order, row.id));
        m.open(e, null);
      },
    };
  };
  // the menu over the rows picked when it opened (the row right-clicked when it was not among them)
  const menu: ReactNode = m.menu && o.menu ? <ContextMenu x={m.menu.x} y={m.menu.y} entries={o.menu(picked)} onClose={m.close} /> : null;
  return { picked, rowProps, menu, clear: () => setPick(NO_PICK), pickOnly: (id: number) => setPick(pickRow(NO_PICK, order, id)) };
}

/** The foot of a list table: the Total row over the rows shown and, when several rows are picked, their sum (as
 *  Excel's status bar). `cells` draws a row's cells from its label and its sums. */
export function PickFoot({ shown, picked, children }: { shown: number; picked: number; children: (which: "total" | "picked") => ReactNode }) {
  if (!shown) return null;
  return (
    <tfoot className="pick-foot">
      {picked > 1 && <tr className="pick-foot-picked">{children("picked")}</tr>}
      <tr>{children("total")}</tr>
    </tfoot>
  );
}
