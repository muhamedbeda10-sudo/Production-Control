"use client";

// The stage cells' keyboard and number box, shared by the tracker's MO rows
// and its merged BOM rows (components/MasterTrackerTable.tsx).

/** Keyboard manners for the stage cells, borrowed from a spreadsheet: the
 *  arrows walk the grid, a digit typed on a focused cell starts the entry,
 *  and LEAVING the cell — an arrow, Tab, Enter or a click elsewhere —
 *  records what was typed. There is no tick to press; Escape drops it. */
type NavDir = "left" | "right" | "up" | "down";
function navDir(key: string): NavDir | null {
  return key === "ArrowLeft" ? "left" : key === "ArrowRight" ? "right" : key === "ArrowUp" ? "up" : key === "ArrowDown" || key === "Enter" ? "down" : null;
}
/** Focus the neighbouring stage cell. Left/right step along the row; up/down
 *  find the same column (`data-nav`) in the nearest row that has it, so a
 *  merged BOM row and the MO rows under it share one column walk. */
function moveFocus(from: HTMLElement, dir: NavDir): boolean {
  const tr = from.closest("tr");
  const table = from.closest("table");
  if (!tr || !table) return false;
  let target: HTMLElement | null | undefined;
  if (dir === "left" || dir === "right") {
    const cells = Array.from(tr.querySelectorAll<HTMLElement>("[data-nav]"));
    target = cells[cells.indexOf(from) + (dir === "right" ? 1 : -1)];
  } else {
    const col = from.dataset.nav ?? "";
    const rows = Array.from(table.querySelectorAll("tr"));
    for (let i = rows.indexOf(tr) + (dir === "down" ? 1 : -1); i >= 0 && i < rows.length && !target; i += dir === "down" ? 1 : -1) {
      target = rows[i].querySelector<HTMLElement>(`[data-nav="${CSS.escape(col)}"]`);
    }
  }
  if (!target) return false;
  target.focus();
  return true;
}
/** Keys on a cell that is NOT being edited: a digit starts the entry with
 *  that digit, an arrow moves. Enter falls through to the button's click,
 *  which opens the entry with the figure selected. */
export function cellKeys(e: React.KeyboardEvent<HTMLElement>, startWith: (digit: string) => void) {
  if (/^\d$/.test(e.key)) { e.preventDefault(); startWith(e.key); return; }
  const dir = navDir(e.key);
  if (dir && e.key !== "Enter") { e.preventDefault(); moveFocus(e.currentTarget, dir); }
}

/** The number box inside a stage cell being edited. */
export function CellInput({ col, value, selectAll, label, onChange, onCommit, onCancel }: {
  col: string; value: string; selectAll: boolean; label: string;
  onChange: (v: string) => void; onCommit: () => void; onCancel: () => void;
}) {
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      data-nav={col}
      value={value}
      autoFocus
      // opened by a click: the figure is selected, typing replaces it; opened
      // by a digit: the caret follows that digit
      onFocus={(e) => { if (selectAll) e.currentTarget.select(); else { const n = e.currentTarget.value.length; e.currentTarget.setSelectionRange(n, n); } }}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      onBlur={onCommit}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); onCancel(); return; }
        const dir = navDir(e.key);
        if (!dir) return; // Tab is native: the next cell takes focus and the blur records
        e.preventDefault();
        if (!moveFocus(e.currentTarget, dir)) e.currentTarget.blur();
      }}
      className="w-16 border rounded-md px-1 py-0.5 text-center font-bold tabnum bg-surface"
      aria-label={label}
    />
  );
}
