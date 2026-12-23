import { headerText, hydrated, swallowClick } from "@/components/tableDom";
import { cellStarts, columnKeys, tableKey } from "@/lib/domain/columnOrder";
import { clampWidth, pageHasWidths, widthPref, widthsFor, withoutWidths, withWidths, type WidthStore } from "@/lib/domain/columnWidths";

// Every table's columns widened and narrowed as in Excel (Beda 16-12, #908):
// drag a head's right edge, double-click it to fit the column to its
// content. Plain DOM, no React, beside the column order's engine
// (components/columnOrderEngine.ts; both mounted by ColumnOrder): it reads the
// columns as they stand on screen — moved and hidden by that engine — and
// works on them by their heads' names (lib/domain/columnWidths holds the
// arithmetic and what is kept).
//
// A table with widths of its own is laid out fixed: a colgroup the engine
// keeps (data-cw) gives each shown column its width, the table is as wide as
// its columns, and text that does not fit is cut with "…" (app/(now)/globals.css).
// A column it has no width for takes its content's width. Every other table
// is left as it is drawn. Pinned identifier columns (.stick), tables shown as
// cards and a table under data-no-resize are not resized.

type Cell = HTMLTableCellElement;

/** The pixels at a head's right edge that take the resize, and at its left edge (the column before). */
const EDGE_RIGHT = 6;
const EDGE_LEFT = 3;

interface Model {
  key: string;
  keys: string[];
  /** The lowest head over each shown column, in the order they read. */
  leaf: Cell[];
  /** Each head cell's first shown column and how many it covers. */
  at: Map<Cell, { start: number; span: number }>;
}

const resizable = (table: HTMLTableElement) =>
  table.getAttribute("data-cards") !== "on" && !table.closest("[data-no-resize]") && !!table.tHead && table.tHead.rows.length > 0;
const shownCells = (row: HTMLTableRowElement) => Array.from(row.cells).filter((c) => !c.hasAttribute("data-col-hidden"));
const pinned = (c: Cell) => c.matches(".stick, .sticky");

/** The table's head cell an event is on, with its table. */
function headAt(target: EventTarget | null): { th: Cell; table: HTMLTableElement } | null {
  const th = target instanceof Element ? target.closest("th") : null;
  const sec = th?.parentElement?.parentElement;
  const table = sec?.parentElement;
  if (!th || sec?.tagName !== "THEAD" || !(table instanceof HTMLTableElement)) return null;
  return { th: th as Cell, table };
}

export class Resizer {
  store: WidthStore;
  private save: (key: string, value: string) => void;
  private announce: (text: string) => void;
  /** The tables laid out fixed now. */
  private fixed = new Set<HTMLTableElement>();
  private pending = new Set<HTMLTableElement>();
  private frame = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private mo: MutationObserver;
  private unsaved = new Set<string>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private edgeTh: Cell | null = null;
  private drag: null | { table: HTMLTableElement; model: Model; col: number; x0: number; w0: number; widths: number[]; on: boolean } = null;

  constructor(store: WidthStore, on: { save: (key: string, value: string) => void; announce: (text: string) => void }) {
    this.store = store;
    this.save = on.save;
    this.announce = on.announce;
    this.mo = new MutationObserver((records) => this.onMutations(records));
  }

  start() {
    this.mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["colspan", "data-col-hidden", "data-cards"] });
    document.addEventListener("pointermove", this.onHover, { passive: true });
    document.addEventListener("pointerdown", this.onDown, true);
    document.addEventListener("dblclick", this.onDouble, true);
    document.addEventListener("pointerover", this.onCellOver, { passive: true });
    this.scanAll();
  }

  stop() {
    this.mo.disconnect();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.retry);
    clearTimeout(this.saveTimer);
    this.endDrag(false);
    this.flush();
    document.removeEventListener("pointermove", this.onHover);
    document.removeEventListener("pointerdown", this.onDown, true);
    document.removeEventListener("dblclick", this.onDouble, true);
    document.removeEventListener("pointerover", this.onCellOver);
  }

  // ---- the columns as they read ----

  private model(table: HTMLTableElement): Model | null {
    if (!resizable(table)) return null;
    const rows = Array.from(table.tHead!.rows);
    const cells = rows.map(shownCells);
    const starts = cellStarts(cells.map((r) => r.map((c) => [c.colSpan, c.rowSpan] as const)));
    const leaf: Cell[] = [];
    const leafStart: number[] = [];
    const at = new Map<Cell, { start: number; span: number }>();
    cells.forEach((r, i) => r.forEach((c, j) => {
      const start = starts[i][j];
      const span = Math.max(1, c.colSpan);
      at.set(c, { start, span });
      for (let k = 0; k < span; k++) { leaf[start + k] = c; leafStart[start + k] = start; }
    }));
    if (leaf.length < 2 || leaf.some((c) => !c)) return null;
    const labels = leaf.map((c, i) => {
      const text = c.dataset.col || headerText(c);
      return c.colSpan > 1 ? `${text}:${i - leafStart[i] + 1}` : text;
    });
    const keys = columnKeys(labels);
    return { key: tableKey(location.pathname, keys), keys, leaf, at };
  }

  /** Each shown column's width on screen now. */
  private measured(model: Model): number[] {
    return model.leaf.map((c) => c.getBoundingClientRect().width / Math.max(1, c.colSpan));
  }

  /** Each shown column's width at its content (the table drawn at its own widths, unconstrained). */
  private natural(table: HTMLTableElement, model: Model): number[] {
    const was = this.fixed.has(table);
    this.unfix(table);
    table.style.width = "max-content";
    table.style.minWidth = "0";
    const out = this.measured(model);
    table.style.removeProperty("width");
    table.style.removeProperty("min-width");
    if (was) this.fixed.add(table); // laid out again by the caller
    return out;
  }

  // ---- laying a table out ----

  private unfix(table: HTMLTableElement) {
    table.querySelector(":scope > colgroup[data-cw]")?.remove();
    table.removeAttribute("data-cw");
    for (const p of ["table-layout", "width", "min-width", "max-width"]) table.style.removeProperty(p);
    this.fixed.delete(table);
  }

  /** The table at these widths (one a shown column). */
  private fix(table: HTMLTableElement, widths: number[]) {
    let group = table.querySelector<HTMLTableColElement>(":scope > colgroup[data-cw]");
    if (!group) {
      group = document.createElement("colgroup");
      group.setAttribute("data-cw", "");
      table.insertBefore(group, table.firstChild);
    }
    while (group.children.length > widths.length) group.lastElementChild!.remove();
    while (group.children.length < widths.length) group.appendChild(document.createElement("col"));
    widths.forEach((w, i) => { (group.children[i] as HTMLElement).style.width = `${Math.round(w)}px`; });
    table.setAttribute("data-cw", "");
    table.style.tableLayout = "fixed";
    table.style.width = `${Math.round(widths.reduce((a, b) => a + b, 0))}px`;
    table.style.minWidth = "0";
    table.style.maxWidth = "none";
    this.fixed.add(table);
  }

  /** The table at its saved widths, or as it is drawn when it has none. */
  apply(table: HTMLTableElement) {
    if (!table.isConnected) { this.fixed.delete(table); return; }
    if (!hydrated(table)) { this.pending.add(table); this.later(); return; }
    const model = this.model(table);
    const set = model ? widthsFor(this.store, model.key, model.keys) : {};
    if (!model || Object.keys(set).length === 0) { if (this.fixed.has(table)) this.unfix(table); return; }
    const free = model.keys.some((k, i) => set[k] === undefined && !pinned(model.leaf[i]));
    const base = free ? this.natural(table, model) : this.measured(model);
    this.fix(table, model.keys.map((k, i) => (pinned(model.leaf[i]) ? base[i] : set[k] ?? base[i])));
  }

  private later() {
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.schedule([...this.pending]), 250);
  }

  /** These tables laid out again before the next paint, once React and the column order are done. */
  private schedule(tables: Iterable<HTMLTableElement>) {
    for (const t of tables) this.pending.add(t);
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const list = [...this.pending];
      this.pending.clear();
      for (const t of list) this.apply(t);
      this.mo.takeRecords(); // our own colgroup and styles
    });
  }

  scanAll() {
    for (const t of [...this.fixed]) if (!t.isConnected) this.fixed.delete(t);
    if (this.fixed.size === 0 && !pageHasWidths(this.store, location.pathname)) return;
    this.schedule(document.querySelectorAll("table"));
  }

  private onMutations(records: MutationRecord[]) {
    if (this.drag) return;
    const watch = this.fixed.size > 0 || pageHasWidths(this.store, location.pathname);
    if (!watch) return;
    const tables = new Set<HTMLTableElement>();
    for (const r of records) {
      const target = r.target instanceof Element ? r.target : null;
      if (r.type === "childList") {
        for (const n of r.addedNodes) {
          if (!(n instanceof Element)) continue;
          if (n.tagName === "TABLE") tables.add(n as HTMLTableElement);
          else if (n.tagName !== "COL" && n.tagName !== "COLGROUP" && n.firstElementChild) for (const t of n.getElementsByTagName("table")) tables.add(t);
        }
      }
      const t = target?.closest("table");
      // a change inside a table: its columns may have moved, shown or hidden, or its content changed
      if (t && !(r.type === "childList" && [...r.addedNodes, ...r.removedNodes].every((n) => n instanceof Element && (n.tagName === "COL" || n.tagName === "COLGROUP")))) tables.add(t);
      else if (target?.tagName === "TABLE") tables.add(target as HTMLTableElement);
    }
    if (tables.size) this.schedule(tables);
  }

  // ---- saving ----

  private setWidths(table: HTMLTableElement, model: Model, set: Record<string, number | null>) {
    const { store, changed } = withWidths(this.store, model.key, model.keys, set);
    this.store = store;
    this.apply(table);
    this.mo.takeRecords();
    this.saveSoon(changed);
  }

  private saveSoon(keys: readonly string[]) {
    for (const k of keys) this.unsaved.add(k);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 400);
  }

  private flush() {
    for (const key of this.unsaved) {
      const p = widthPref(key, this.store[key]);
      this.save(p.key, p.value);
    }
    this.unsaved.clear();
  }

  // ---- the head's menu ----

  /** The column a head stands for (its last, for a band), or -1. */
  private colOf(model: Model, th: Cell): number {
    const a = model.at.get(th);
    return a ? a.start + a.span - 1 : -1;
  }

  /** Whether this head's table has widths of its own. */
  sized(table: HTMLTableElement): boolean {
    return this.fixed.has(table);
  }

  /** The column fitted to its content. */
  fit(table: HTMLTableElement, th: Cell) {
    const model = this.model(table);
    const col = model ? this.colOf(model, th) : -1;
    if (!model || col < 0 || pinned(model.leaf[col])) return;
    const current = this.measured(model);
    const content = this.natural(table, model)[col];
    // a table not sized yet keeps every column as it reads now
    const set: Record<string, number> = this.fixed.has(table) ? {} : Object.fromEntries(model.keys.map((k, i) => [k, current[i]]));
    set[model.keys[col]] = content;
    this.setWidths(table, model, set);
    this.announce(`${headerText(model.leaf[col]) || "Column"} fitted to its content`);
  }

  /** Every column back to the width the table draws it at. */
  reset(table: HTMLTableElement) {
    const model = this.model(table);
    if (!model) return;
    const { store, changed } = withoutWidths(this.store, model.key, model.keys);
    this.store = store;
    this.unfix(table);
    this.mo.takeRecords();
    this.saveSoon(changed);
    this.announce("Column widths back to the table's own");
  }

  // ---- the edge, dragged ----

  /** The column whose right edge the pointer is on, with its table's model. */
  private edgeAt(e: PointerEvent | MouseEvent): { table: HTMLTableElement; model: Model; col: number } | null {
    if ("pointerType" in e && e.pointerType === "touch") return null;
    const h = headAt(e.target);
    if (!h || !resizable(h.table) || !hydrated(h.table)) return null;
    const r = h.th.getBoundingClientRect();
    const right = r.right - e.clientX <= EDGE_RIGHT;
    const left = e.clientX - r.left <= EDGE_LEFT;
    if (!right && !left) return null;
    const model = this.model(h.table);
    if (!model) return null;
    const a = model.at.get(h.th);
    if (!a) return null;
    const col = right ? a.start + a.span - 1 : a.start - 1;
    if (col < 0 || pinned(model.leaf[col])) return null;
    return { table: h.table, model, col };
  }

  private onHover = (e: PointerEvent) => {
    if (this.drag || e.buttons) return;
    const h = headAt(e.target);
    const on = h && this.edgeAt(e) ? h.th : null;
    if (on === this.edgeTh) return;
    this.edgeTh?.removeAttribute("data-col-edge");
    on?.setAttribute("data-col-edge", "");
    this.edgeTh = on;
  };

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.drag || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const hit = this.edgeAt(e);
    if (!hit) return;
    // the edge's own: not a column moved, nor a sort opened
    e.preventDefault();
    e.stopPropagation();
    const widths = this.measured(hit.model);
    this.drag = { ...hit, x0: e.clientX, w0: widths[hit.col], widths, on: false };
    document.documentElement.setAttribute("data-col-resizing", "");
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onCancel);
    window.addEventListener("keydown", this.onEscape, true);
  };

  private onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    const dx = e.clientX - d.x0;
    if (!d.on && Math.abs(dx) < 2) return;
    d.on = true;
    const widths = [...d.widths];
    widths[d.col] = clampWidth(d.w0 + dx);
    this.fix(d.table, widths);
    this.mo.takeRecords();
  };

  private onUp = () => this.endDrag(true);
  private onCancel = () => this.endDrag(false);
  private onEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.drag) return;
    e.preventDefault();
    e.stopPropagation();
    this.endDrag(false);
  };

  private endDrag(keep: boolean) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    document.documentElement.removeAttribute("data-col-resizing");
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onCancel);
    window.removeEventListener("keydown", this.onEscape, true);
    if (!d.on) return;
    swallowClick(400);
    if (!keep) { this.apply(d.table); this.mo.takeRecords(); return; }
    const w = (d.table.querySelector(":scope > colgroup[data-cw]")?.children[d.col] as HTMLElement | undefined)?.style.width;
    const px = clampWidth(parseFloat(w ?? "") || d.w0);
    // the first width set on a table keeps every other column as it reads now (Excel: every column has its width)
    const set: Record<string, number> = Object.fromEntries(d.model.keys.map((k, i) => [k, d.widths[i]]));
    set[d.model.keys[d.col]] = px;
    this.setWidths(d.table, d.model, set);
    this.announce(`${headerText(d.model.leaf[d.col]) || "Column"} ${px} pixels wide`);
  }

  private onDouble = (e: MouseEvent) => {
    const hit = this.edgeAt(e);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    this.fit(hit.table, hit.model.leaf[hit.col]);
  };

  /** A cell cut short in a resized table shows its whole text on hover. */
  private onCellOver = (e: PointerEvent) => {
    const cell = e.target instanceof Element ? e.target.closest("td, th") : null;
    if (!(cell instanceof HTMLTableCellElement) || cell.hasAttribute("title") || !cell.closest("table[data-cw]")) return;
    if (cell.scrollWidth > cell.clientWidth + 1) {
      const text = cell.textContent?.replace(/\s+/g, " ").trim();
      if (text) cell.setAttribute("title", text);
    }
  };
}
