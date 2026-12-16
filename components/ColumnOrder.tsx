"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowLeftToLine, ArrowRight, ArrowRightToLine, Columns3, Eye, EyeOff, MoveHorizontal, RotateCcw } from "lucide-react";
import { ContextMenu, useContextMenu, type MenuEntry } from "@/components/ContextMenu";
import { FloatingPanel } from "@/components/Popover";
import { Reorderer, type Moves } from "@/components/columnOrderEngine";
import { Resizer } from "@/components/columnWidthEngine";
import { saveUserPref } from "@/app/prefs/actions";
import { ordersFromPrefs } from "@/lib/domain/columnOrder";
import { widthsFromPrefs } from "@/lib/domain/columnWidths";

// Every table's columns can be put in the order a person wants and shown or
// hidden: drag a column head sideways (the mouse), or open its menu —
// right-click it, or hold it on a phone — for Move left / right / to the
// start / to the end, Hide column and Show for the hidden ones, or
// Ctrl+Shift+← → on a focused head. Ctrl / Shift + click picks several heads
// to hide at once, as in a spreadsheet; the columns ▾ over a table's head
// lists every column with a tick to show or hide it. The columns left take
// the room of the hidden ones. The order is kept on the account
// (lib/domain/columnOrder), one setting a table, and comes back on every
// computer.
//
// The tables themselves know nothing of it: their cells are moved here,
// after React has drawn them, the way TableCards labels them. Each cell's
// place in React's own order is remembered, so a row React adds or redraws
// is put back in the chosen order before the screen paints, and every
// cell lands under its own head:
//   · a cell React inserts goes just before the cell it was inserted
//     before — its place in React's order is worked out from that;
//   · a merged cell (a band over a run of columns, a Total spanning the
//     labels) keeps its columns side by side — a move that would split it
//     is refused, and a table whose rows would split one keeps its own order;
//   · a pinned identifier column (.stick) stays where it is.
// A table opts out with data-no-reorder on it or on a parent.
//
// Its columns are widened and narrowed as in Excel too (#908): drag a head's
// right edge, double-click it to fit the column to its content; the head's
// menu fits it or puts every width back (components/columnWidthEngine.ts,
// kept on the account beside the order: lib/domain/columnWidths).


/** The column chooser, open for a table. */
interface ChooserAt { table: HTMLTableElement; x: number; y: number; engine: Reorderer }

/** Mounted once in the layout: the head's menu (a right-click on a column's
 *  head), the column chooser it opens, and the spoken word of each change. */
export function ColumnOrder({ saved, widths }: { saved: { key: string; value: string }[]; widths: { key: string; value: string }[] }) {
  const pathname = usePathname();
  const engine = useRef<Reorderer | null>(null);
  const sizer = useRef<Resizer | null>(null);
  const { menu, open, close } = useContextMenu<Moves & { sized: boolean }>();
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; });
  const [said, setSaid] = useState("");
  const [chooser, setChooser] = useState<ChooserAt | null>(null);
  const closeChooser = useCallback(() => setChooser(null), []);
  const initial = useMemo(() => ordersFromPrefs(saved), []); // eslint-disable-line react-hooks/exhaustive-deps -- read once; the engine keeps it after
  const initialWidths = useMemo(() => widthsFromPrefs(widths), []); // eslint-disable-line react-hooks/exhaustive-deps -- read once; the engine keeps it after

  useEffect(() => {
    // saves go out one after another, so a quick run of changes lands in order
    let queue: Promise<unknown> = Promise.resolve();
    const r = new Reorderer(initial, {
      announce: setSaid,
      openMenu: (e, moves) => openRef.current(e, { ...moves, sized: !!sizer.current?.sized(moves.table) }),
      save: (key, value) => { queue = queue.then(() => saveUserPref({ key, value })).catch(() => undefined); },
    });
    engine.current = r;
    r.start();
    return () => {
      r.stop();
      engine.current = null;
    };
  }, [initial]);

  useEffect(() => {
    let queue: Promise<unknown> = Promise.resolve();
    const r = new Resizer(initialWidths, {
      announce: setSaid,
      save: (key, value) => { queue = queue.then(() => saveUserPref({ key, value })).catch(() => undefined); },
    });
    sizer.current = r;
    r.start();
    return () => {
      r.stop();
      sizer.current = null;
    };
  }, [initialWidths]);

  // a new page: its tables take their layouts once it has drawn
  useEffect(() => {
    const id = requestAnimationFrame(() => { engine.current?.scanAll(); sizer.current?.scanAll(); });
    return () => cancelAnimationFrame(id);
  }, [pathname]);

  let entries: MenuEntry[] = [];
  if (menu) {
    const m = menu.payload;
    const hint = "Or drag the column's head sideways";
    const one = m.count === 1;
    entries = [
      { heading: m.name },
      ...(one ? [
        { key: "left", label: "Move left", icon: ArrowLeft, hint: `${hint} · Ctrl+Shift+←`, disabled: !m.left, onSelect: () => m.commit(m.left) },
        { key: "right", label: "Move right", icon: ArrowRight, hint: `${hint} · Ctrl+Shift+→`, disabled: !m.right, onSelect: () => m.commit(m.right) },
        { key: "start", label: "Move to the start", icon: ArrowLeftToLine, hint, disabled: !m.start, onSelect: () => m.commit(m.start) },
        { key: "end", label: "Move to the end", icon: ArrowRightToLine, hint, disabled: !m.end, onSelect: () => m.commit(m.end) },
        { sep: true } as const,
      ] : []),
      {
        key: "hide", label: one ? "Hide column" : `Hide ${m.count} columns`, icon: EyeOff,
        hint: m.hide ? "Ctrl + click heads to pick several, Shift + click for a run of them" : "At least one column stays shown",
        disabled: !m.hide, onSelect: () => m.hide?.(),
      },
      ...(m.hidden.length > 0 ? [
        { heading: `Hidden · ${m.hidden.length}` },
        ...m.hidden.slice(0, 6).map((h, i) => ({ key: `show-${i}`, label: `Show ${h.name}`, icon: Eye, onSelect: h.show })),
        ...(m.hidden.length > 1 ? [{ key: "show-all", label: "Show all columns", icon: Eye, onSelect: m.showAll }] : []),
      ] : []),
      { key: "choose", label: "Choose columns…", icon: Columns3, hint: "Every column, each with a tick to show or hide it", onSelect: () => { if (engine.current) setChooser({ table: m.table, x: menu.x, y: menu.y, engine: engine.current }); } },
      { sep: true },
      ...(one ? [{ key: "fit", label: "Fit column width", icon: MoveHorizontal, hint: "Or double-click the head's right edge · drag the edge to widen or narrow it", onSelect: () => sizer.current?.fit(m.table, m.th) }] : []),
      { key: "widths", label: "Reset column widths", icon: RotateCcw, hint: "Every column back to the width the table gives it", disabled: !m.sized, onSelect: () => sizer.current?.reset(m.table) },
      { key: "reset", label: "Reset column order", icon: RotateCcw, hint: "Every column back where the table has it", disabled: !m.custom, onSelect: () => m.commit(null) },
    ];
  }

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">{said}</div>
      {menu && <ContextMenu x={menu.x} y={menu.y} entries={entries} onClose={close} />}
      {chooser && <ColumnChooser at={chooser} onClose={closeChooser} />}
    </>
  );
}

/** Every column of a table, each with a tick: shown or hidden, live. */
function ColumnChooser({ at, onClose }: { at: ChooserAt; onClose: () => void }) {
  const { engine } = at;
  const box = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const [pos, setPos] = useState({ left: at.x, top: at.y });
  const cols = engine.columns(at.table) ?? [];
  const hiddenCount = cols.filter((c) => c.hidden).length;
  const shownCount = cols.length - hiddenCount;

  // on screen, from the point it opened at (its right edge there, room permitting)
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos({
      left: Math.max(4, Math.min(at.x - r.width, window.innerWidth - r.width - 4)),
      top: Math.max(4, Math.min(at.y, window.innerHeight - r.height - 4)),
    });
  }, [at.x, at.y]);

  useEffect(() => { box.current?.querySelector<HTMLElement>("input:not(:disabled)")?.focus({ preventScroll: true }); }, []);

  if (!at.table.isConnected || cols.length === 0) return null;
  return (
    <FloatingPanel label="Show or hide columns" onClose={onClose} boxRef={box} className="col-chooser w-64" style={{ left: pos.left, top: pos.top }}>
      <div className="dt-menu-head">Columns · {shownCount} of {cols.length} shown</div>
      <div className="dt-menu-list">
        {cols.map((c) => (
          <label key={c.col} className="dt-menu-opt" title={c.locked ? "A pinned column always shows" : undefined}>
            <input
              type="checkbox"
              checked={!c.hidden}
              disabled={c.locked || (!c.hidden && shownCount <= 1)}
              onChange={(e) => { engine.choose(at.table, [c.col], !e.target.checked); redraw((n) => n + 1); }}
            />
            <span className="truncate">{c.name}</span>
          </label>
        ))}
      </div>
      <div className="dt-menu-foot">
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => { engine.resetTable(at.table); redraw((n) => n + 1); }}>Reset</button>
        <button type="button" className="btn btn-sm btn-secondary" disabled={hiddenCount === 0} onClick={() => { engine.choose(at.table, cols.filter((c) => c.hidden).map((c) => c.col), false); redraw((n) => n + 1); }}>Show all</button>
        <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>Done</button>
      </div>
    </FloatingPanel>
  );
}
