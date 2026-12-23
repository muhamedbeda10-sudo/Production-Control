import { headerText, hydrated, swallowClick } from "@/components/tableDom";
import {
  cellStarts, columnKeys, hiddenColumns, hiddenFor, isIdentity, mergeOrder, moveColumn, nearestValidMove, orderPref, orderValid, pageHasOrders, pinLocked,
  renameColumns, savedOrderFor, spreadHidden, tableKey, withHidden, withOrder, type ColSpan, type TableOrders,
} from "@/lib/domain/columnOrder";

// The cells of every table moved into the order its person chose, and the
// columns they hid taken off the screen (components/ColumnOrder.tsx mounts
// it; lib/domain/columnOrder holds the arithmetic). Plain DOM, no React: it
// works on what React has drawn. A hidden column's cells wear
// data-col-hidden (display: none, app/(now)/globals.css), so the table's other
// columns take the room; a merged cell hides only once all its columns are.

type Cell = HTMLTableCellElement;

// A merged cell over some hidden columns is narrowed to the columns still
// shown (a hidden column's cells leave the table's grid, so the full span
// would push every cell after it one column over). Its own span, the one
// React drew, is kept here; when React draws it again (a colspan written
// that is not one of ours) its new span is its own.
const ownSpan = new WeakMap<Cell, number>();
/** The colspans we wrote and have not yet seen come back as mutations. */
const ourWrites = new WeakMap<Cell, number>();
/** A colspan record of one of our own writes, passed by (true) — the rest are React's. */
const passOurWrite = (r: MutationRecord): boolean => {
  if (r.type !== "attributes" || !(r.target instanceof HTMLTableCellElement)) return false;
  const mine = ourWrites.get(r.target) ?? 0;
  if (mine === 0) return false;
  if (mine === 1) ourWrites.delete(r.target);
  else ourWrites.set(r.target, mine - 1);
  return true;
};
/** A cell's span as React drew it, whatever it is narrowed to now. */
const spanOf = (c: Cell): number => ownSpan.get(c) ?? c.colSpan;

interface Model {
  key: string;
  keys: string[];
  /** The columns by their heads' text alone, on a table that named its heads
   *  (data-col) after layouts had been saved under their text; else null. */
  textKeys: string[] | null;
  n: number;
  /** Each column's lowest head, and that head's first column. */
  leaf: (Cell | null)[];
  leafStart: number[];
  locked: Set<number>;
  movable: boolean[];
}

interface Applied {
  perm: number[];
  pos: number[];
  hidden: Set<number>;
}

/** What a head's menu can do: move its column, hide it (or the heads
 *  selected with it), show what is hidden. */
export interface Moves {
  name: string;
  /** How many columns the menu acts on: the selected heads, else this one. */
  count: number;
  /** The table is in an order of its own. */
  custom: boolean;
  left: number[] | null;
  right: number[] | null;
  start: number[] | null;
  end: number[] | null;
  commit: (next: number[] | null) => void;
  /** Hides the column(s), or null when that would hide every column. */
  hide: (() => void) | null;
  /** The hidden columns, each with its Show. */
  hidden: { name: string; show: () => void }[];
  showAll: () => void;
  table: HTMLTableElement;
  /** The column's head. */
  th: HTMLTableCellElement;
}

/** A table's columns as the chooser lists them, in the order they read. */
export interface ColumnChoice { col: number; name: string; hidden: boolean; locked: boolean }


const SECTION = new Set(["THEAD", "TBODY", "TFOOT"]);
const MOVE_PX = 6;
const EDGE_PX = 48;

const inverse = (perm: readonly number[]) => {
  const pos: number[] = [];
  perm.forEach((c, v) => { pos[c] = v; });
  return pos;
};
const identity = (n: number) => Array.from({ length: n }, (_, i) => i);
const sectionsOf = (t: HTMLTableElement) => [t.tHead, ...Array.from(t.tBodies), t.tFoot].filter((s): s is HTMLTableSectionElement => !!s);
const hasRowSpan = (s: HTMLTableSectionElement) => Array.from(s.querySelectorAll<Cell>(":scope > tr > [rowspan]")).some((c) => c.rowSpan !== 1);
const headOf = (el: Element | null): { th: Cell; table: HTMLTableElement } | null => {
  const th = el?.closest("th");
  const sec = th?.parentElement?.parentElement;
  const table = sec?.parentElement;
  if (!th || sec?.tagName !== "THEAD" || !(table instanceof HTMLTableElement)) return null;
  return { th: th as Cell, table };
};
/** Every merged cell's run of columns in a read run of rows. */
const spansOf = ({ nats, starts }: { nats: Cell[][]; starts: number[][] }): ColSpan[] =>
  nats.flatMap((cells, r) => cells.flatMap((c, i) => (spanOf(c) > 1 ? [{ start: starts[r][i], len: spanOf(c) }] : [])));
const nameOf = (model: { leaf: (Cell | null)[] }, col: number) => headerText(model.leaf[col]!) || "Column";
const FIELD = "input, textarea, select, [contenteditable]";

/** A moved node drops the focus (a cell being typed in, a focused head): it is put back. */
function keepFocus(fn: () => void) {
  const focused = document.activeElement;
  fn();
  if (focused instanceof HTMLElement && focused !== document.activeElement && focused.isConnected) focused.focus({ preventScroll: true });
}
/** Parts of a head with a job of their own: a press there is theirs, not a drag. */
const OWN_PRESS = "button, a, input, select, textarea, label, [role=button], [contenteditable], .dt-sort";

export class Reorderer {
  orders: TableOrders;
  private rank = new WeakMap<Element, number>();
  private applied = new Map<HTMLTableElement, Applied>();
  private waiting = new Set<HTMLTableElement>();
  private retry: ReturnType<typeof setTimeout> | undefined;
  private tries = 0;
  private mo: MutationObserver;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private drag: null | {
    table: HTMLTableElement; model: Model; col: number; perm: number[]; spans: ColSpan[];
    x0: number; y0: number; on: boolean; ghost?: HTMLDivElement; bar?: HTMLDivElement; src: Cell[];
    x: number; y: number; next: number[] | null; scroll: number; frame: number;
    /** The scroll box the table moves sideways in. */
    box: HTMLElement;
  } = null;

  private announce: (text: string) => void;
  private openMenu: (e: MouseEvent, moves: Moves) => void;
  private save: (key: string, value: string) => void;
  /** The heads picked with Ctrl / Shift + click, to hide together. */
  private selected: { table: HTMLTableElement; cols: Set<number>; anchor: number } | null = null;
  /** The tables moved since the last save — each saved once the moves settle. */
  private unsaved = new Set<string>();

  constructor(orders: TableOrders, on: {
    announce: (text: string) => void;
    openMenu: (e: MouseEvent, moves: Moves) => void;
    save: (key: string, value: string) => void;
  }) {
    this.orders = orders;
    this.announce = on.announce;
    this.openMenu = on.openMenu;
    this.save = on.save;
    this.mo = new MutationObserver((records) => this.onMutations(records));
  }

  start() {
    this.mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["colspan"] });
    document.addEventListener("pointerdown", this.onDown);
    document.addEventListener("pointerover", this.onOver);
    document.addEventListener("contextmenu", this.onMenu, true);
    document.addEventListener("keydown", this.onKey);
    this.scanAll();
  }

  stop() {
    this.mo.takeRecords().forEach(passOurWrite);
    this.mo.disconnect();
    this.endDrag(false);
    clearTimeout(this.retry);
    clearTimeout(this.saveTimer);
    this.flush();
    document.removeEventListener("pointerdown", this.onDown);
    document.removeEventListener("pointerover", this.onOver);
    document.removeEventListener("contextmenu", this.onMenu, true);
    document.removeEventListener("keydown", this.onKey);
  }

  // ---- React's order, remembered ----

  /** A row's cells in React's order, each one's place kept. A cell not seen
   *  before was put in by React just before the next cell it knows of (or
   *  at the end), which places it among the rest. */
  private natural(row: HTMLTableRowElement, fresh: boolean): Cell[] {
    const dom = Array.from(row.cells);
    // a table not in an order of ours is in React's order as it stands
    if (fresh || !dom.some((c) => this.rank.has(c))) {
      dom.forEach((c, i) => this.rank.set(c, i));
      return dom;
    }
    const known = dom.filter((c) => this.rank.has(c)).map((c) => this.rank.get(c)!).sort((a, b) => a - b);
    const below = (r: number) => { let lo = -1; for (const k of known) { if (k < r) lo = k; else break; } return lo; };
    let run: Cell[] = [];
    for (const c of dom) {
      if (!this.rank.has(c)) { run.push(c); continue; }
      if (run.length) {
        const hi = this.rank.get(c)!;
        const lo = below(hi);
        run.forEach((x, i) => this.rank.set(x, lo + ((hi - lo) * (i + 1)) / (run.length + 1)));
        run = [];
      }
    }
    const top = known.length ? known[known.length - 1] : -1;
    run.forEach((x, i) => this.rank.set(x, top + i + 1));
    const nat = dom.slice().sort((a, b) => this.rank.get(a)! - this.rank.get(b)!);
    nat.forEach((c, i) => this.rank.set(c, i));
    return nat;
  }

  /** A run of rows (a thead, a tbody): each row's cells in React's order, and the first column each covers. */
  private read(table: HTMLTableElement, rows: HTMLTableRowElement[]) {
    const fresh = !this.applied.has(table);
    const nats = rows.map((r) => this.natural(r, fresh));
    const starts = cellStarts(nats.map((cells) => cells.map((c) => [spanOf(c), c.rowSpan] as const)));
    return { nats, starts };
  }

  private model(table: HTMLTableElement): Model | null {
    if (table.closest("[data-no-reorder]") || table.querySelector(":scope > colgroup:not([data-cw]) > col, :scope > col")) return null;
    const head = table.tHead;
    if (!head || head.rows.length === 0) return null;
    const { nats, starts } = this.read(table, Array.from(head.rows));
    const leaf: (Cell | null)[] = [];
    const leafStart: number[] = [];
    let n = 0;
    nats.forEach((cells, r) => cells.forEach((c, i) => {
      const s = starts[r][i];
      const span = Math.max(1, spanOf(c));
      n = Math.max(n, s + span);
      for (let k = 0; k < span; k++) { leaf[s + k] = c; leafStart[s + k] = s; }
    }));
    if (n < 2) return null;
    const labelsBy = (nameOfCell: (cell: Cell) => string) => identity(n).map((c) => {
      const cell = leaf[c];
      if (!cell) return "";
      const text = nameOfCell(cell);
      return spanOf(cell) > 1 ? `${text}:${c - leafStart[c] + 1}` : text;
    });
    // a head names its column (data-col: a shared Th's sheet id, a band's
    // stage); a plain head is known by its text
    const keys = columnKeys(labelsBy((cell) => cell.dataset.col || headerText(cell)));
    // a table whose heads were named after layouts had been saved says so (data-cols-named)
    const textKeys = table.hasAttribute("data-cols-named") ? columnKeys(labelsBy(headerText)) : null;
    const locked = new Set(identity(n).filter((c) => !!leaf[c]?.matches(".stick, .sticky")));
    const movable = identity(n).map((c) => !!leaf[c] && spanOf(leaf[c]!) === 1 && !locked.has(c));
    if (movable.filter(Boolean).length < 2) return null;
    return { key: tableKey(location.pathname, keys), keys, textKeys, n, leaf, leafStart, locked, movable };
  }

  /** Every merged cell's run of columns, in all of the table's rows. */
  private spans(table: HTMLTableElement): ColSpan[] {
    return sectionsOf(table).flatMap((sec) => spansOf(this.read(table, Array.from(sec.rows))));
  }

  private currentPerm(table: HTMLTableElement, model: Model): number[] {
    return this.applied.get(table)?.perm ?? identity(model.n);
  }

  /** A row's cells put in the order's places (each cell where its first
   *  column now sits), a cell over hidden columns only hidden. */
  private arrange(row: HTMLTableRowElement, nat: Cell[], starts: number[], a: Pick<Applied, "pos" | "hidden">) {
    const placed = nat.map((c, i) => {
      let v = Infinity;
      const own = Math.max(1, spanOf(c));
      let shown = 0;
      for (let k = 0; k < own; k++) {
        v = Math.min(v, a.pos[starts[i] + k] ?? starts[i] + k);
        if (!a.hidden.has(starts[i] + k)) shown++;
      }
      const hide = shown === 0;
      if (c.hasAttribute("data-col-hidden") !== hide) c.toggleAttribute("data-col-hidden", hide);
      // over hidden columns and shown ones: only as wide as the shown ones
      const span = hide ? own : shown;
      if (span !== own) ownSpan.set(c, own);
      else ownSpan.delete(c);
      if (c.colSpan !== span) {
        ourWrites.set(c, (ourWrites.get(c) ?? 0) + 1);
        c.colSpan = span;
      }
      return { c, v };
    });
    placed.sort((a, b) => a.v - b.v);
    let at = row.firstElementChild;
    for (const { c } of placed) {
      if (c === at) at = at.nextElementSibling;
      else row.insertBefore(c, at);
    }
  }

  /** The table in its saved order — or back in its own, when it has none
   *  any more or its rows would not fit it. */
  apply(table: HTMLTableElement) {
    if (!table.isConnected) { this.applied.delete(table); return; }
    // the head redrawn: the heads picked on it are let go (their cells may be new)
    if (this.selected?.table === table) this.clearSelection();
    if (!hydrated(table)) { this.waiting.add(table); this.later(); return; }
    const model = this.model(table);
    const want = model ? this.saved(model) : null;
    if (!want && !this.applied.has(table)) return;
    const read = sectionsOf(table).map((sec) => ({ rows: Array.from(sec.rows), ...this.read(table, Array.from(sec.rows)) }));
    let perm = want?.perm ?? identity(model?.n ?? 0);
    if (!orderValid(perm, read.flatMap(spansOf))) perm = identity(perm.length);
    const next: Applied = { perm, pos: inverse(perm), hidden: want?.hidden ?? new Set() };
    for (const s of read) s.rows.forEach((row, i) => this.arrange(row, s.nats[i], s.starts[i], next));
    if (!isIdentity(perm) || next.hidden.size > 0) this.applied.set(table, next);
    else this.applied.delete(table);
  }

  /** The table's saved layout read against its columns now, or null for none:
   *  every column in its own place and shown. */
  private saved(model: Model): { perm: number[]; hidden: Set<number> } | null {
    this.adopt(model);
    const layout = savedOrderFor(this.orders, model.key, model.keys);
    // a hidden column stays hidden in every shape of its table (another
    // department picked, a component folded), not only the one it was hidden in
    const hidden = hiddenColumns({ o: [], h: hiddenFor(this.orders, model.key, model.keys) }, model.keys);
    if (!layout && hidden.size === 0) return null;
    const perm = layout ? pinLocked(mergeOrder(layout.o, model.keys), model.locked) : identity(model.n);
    for (const c of model.locked) hidden.delete(c);
    // never a table with nothing left to show
    if (hidden.size >= model.n) hidden.clear();
    return isIdentity(perm) && hidden.size === 0 ? null : { perm, hidden };
  }

  /** The page's layouts saved when this table's columns were known by their
   *  heads' text, under the names the heads give them now — and saved so. */
  private adopt(model: Model) {
    if (!model.textKeys) return;
    const { orders, changed } = renameColumns(this.orders, model.key, model.textKeys, model.keys);
    if (changed.length === 0) return;
    this.orders = orders;
    this.saveSoon(changed);
  }

  /** Rows React added or redrew in one section, put back in their table's
   *  order — the whole section where a cell reaches down over rows. */
  private applyRows(table: HTMLTableElement, sec: HTMLTableSectionElement, changed: HTMLTableRowElement[]) {
    const a = this.applied.get(table);
    if (!a) return;
    const rows = hasRowSpan(sec) ? Array.from(sec.rows) : changed;
    const read = this.read(table, rows);
    if (!orderValid(a.perm, spansOf(read))) { this.apply(table); return; }
    rows.forEach((r, i) => this.arrange(r, read.nats[i], read.starts[i], a));
  }

  /** The head changed (a name, a count in it): the table again only when its columns or order did. */
  private applyHead(table: HTMLTableElement) {
    const a = this.applied.get(table);
    const model = a ? this.model(table) : null;
    const want = model ? this.saved(model) : null;
    if (!a || !want || want.perm.join() !== a.perm.join() || [...want.hidden].join() !== [...a.hidden].join()) { this.apply(table); return; }
    const head = table.tHead!;
    const read = this.read(table, Array.from(head.rows));
    Array.from(head.rows).forEach((r, i) => this.arrange(r, read.nats[i], read.starts[i], a));
  }

  private later() {
    clearTimeout(this.retry);
    if (this.tries > 40) return;
    this.retry = setTimeout(() => {
      this.tries++;
      const tables = [...this.waiting];
      this.waiting.clear();
      this.quiet(() => tables.forEach((t) => this.apply(t)));
    }, 250);
  }

  scanAll() {
    this.tries = 0;
    this.quiet(() => {
      for (const t of [...this.applied.keys()]) if (!t.isConnected) this.applied.delete(t);
      if (this.applied.size === 0 && !this.pageHas()) return;
      for (const t of document.querySelectorAll("table")) this.apply(t);
    });
  }

  /** Our own moves are not React's: what React did first is read, then
   *  ours are made and their records dropped. */
  private quiet(fn: () => void) {
    const pending = this.mo.takeRecords();
    if (pending.length) this.onMutations(pending);
    try { keepFocus(fn); } finally { this.mo.takeRecords().forEach(passOurWrite); }
  }

  /** Whether this page has a table with an order of its own (worked out once a page and change). */
  private hasCache: { path: string; orders: TableOrders; has: boolean } | null = null;
  private pageHas() {
    const path = location.pathname;
    const c = this.hasCache;
    if (c && c.path === path && c.orders === this.orders) return c.has;
    const has = pageHasOrders(this.orders, path);
    this.hasCache = { path, orders: this.orders, has };
    return has;
  }

  private onMutations(records: MutationRecord[]) {
    // a colspan React wrote on a narrowed cell: that is its own span now,
    // and its table is laid out again; our own writes coming back are passed by
    const redrawn = new Set<HTMLTableElement>();
    for (const r of records) {
      if (r.type !== "attributes" || !(r.target instanceof HTMLTableCellElement) || passOurWrite(r)) continue;
      if (!ownSpan.delete(r.target)) continue;
      const t = r.target.closest("table");
      if (t) redrawn.add(t);
    }
    if (this.applied.size === 0 && redrawn.size === 0 && !this.pageHas()) return;
    const tables = new Set<HTMLTableElement>(redrawn);
    const heads = new Set<HTMLTableElement>();
    const rows = new Set<HTMLTableRowElement>();
    for (const r of records) {
      if (r.type === "attributes") continue;
      for (const n of r.addedNodes) {
        if (!(n instanceof Element)) continue;
        const tag = n.tagName;
        if (tag === "TD" || tag === "TH") this.rank.delete(n); // new, or moved by React: placed afresh
        else if (tag === "TABLE") tables.add(n as HTMLTableElement);
        else if (tag === "TR" && n.parentElement && n.parentElement.tagName !== "THEAD") {
          // a row React only moved keeps its cells in place: only a new one is arranged
          const row = n as HTMLTableRowElement;
          if (Array.from(row.cells).some((c) => !this.rank.has(c))) rows.add(row);
        } else if (tag === "TR" || SECTION.has(tag)) {
          const t = n.closest("table");
          if (t) tables.add(t);
        } else if (n.firstElementChild) for (const t of n.getElementsByTagName("table")) tables.add(t);
      }
      const target = r.target;
      if (!(target instanceof Element)) continue;
      const t = target.closest("table");
      if (!t) continue;
      if (target.tagName === "TR") {
        if (target.parentElement?.tagName === "THEAD") tables.add(t);
        else rows.add(target as HTMLTableRowElement);
      } else if (target.closest("thead")) heads.add(t); // a head's name changed (a run folded, a count in it)
    }
    if (tables.size === 0 && heads.size === 0 && rows.size === 0) return;
    // the rows by their section, each section done once
    const bySection = new Map<HTMLTableSectionElement, HTMLTableRowElement[]>();
    for (const row of rows) {
      const sec = row.parentElement;
      if (!row.isConnected || !(sec instanceof HTMLTableSectionElement)) continue;
      bySection.set(sec, [...(bySection.get(sec) ?? []), row]);
    }
    keepFocus(() => {
      for (const t of tables) this.apply(t);
      for (const t of heads) if (!tables.has(t)) this.applyHead(t);
      for (const [sec, list] of bySection) {
        const t = sec.parentElement;
        if (t instanceof HTMLTableElement && !tables.has(t)) this.applyRows(t, sec, list);
      }
    });
    // our own colspans written just now are counted off here, as in quiet():
    // one left counted would pass React's next colspan on that cell by as ours,
    // and the cell would keep the span it had before
    this.mo.takeRecords().forEach(passOurWrite);
  }

  // ---- saving ----

  /** The table in this order with these columns hidden, kept on the account. */
  private setLayout(table: HTMLTableElement, model: Model, perm: number[], hidden: ReadonlySet<number>) {
    const layout = { o: perm.map((c) => model.keys[c]), h: [...hidden].sort((a, b) => a - b).map((c) => model.keys[c]) };
    const own = isIdentity(perm) && hidden.size === 0;
    // what this change hid and showed goes to the table's other shapes on the page
    const before = this.currentHidden(table);
    const hide = [...hidden].filter((c) => !before.has(c)).map((c) => model.keys[c]);
    const show = [...before].filter((c) => !hidden.has(c)).map((c) => model.keys[c]);
    const spread = spreadHidden(withOrder(this.orders, model.key, own ? null : layout), model.key, model.keys, hide, show);
    let next = spread.orders;
    // back in its own layout while the page keeps one for a table like
    // it: its own is saved, so that one is not taken up again
    const kept = () => hiddenColumns({ o: [], h: hiddenFor(next, model.key, model.keys) }, model.keys).size > 0;
    if (own && (savedOrderFor(next, model.key, model.keys) || kept())) next = withOrder(next, model.key, layout);
    this.orders = next;
    this.quiet(() => this.apply(table));
    this.saveSoon([model.key, ...spread.changed]);
  }

  /** These tables' layouts saved once the changes settle. */
  private saveSoon(keys: readonly string[]) {
    for (const k of keys) this.unsaved.add(k);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 400);
  }

  private flush() {
    for (const key of this.unsaved) {
      const p = orderPref(key, this.orders[key]);
      this.save(p.key, p.value);
    }
    this.unsaved.clear();
  }

  private currentHidden(table: HTMLTableElement): Set<number> {
    return new Set(this.applied.get(table)?.hidden ?? []);
  }

  /** Move a column (null: every column back in its own place), and say where it went. */
  private commit(table: HTMLTableElement, model: Model, col: number, perm: number[] | null) {
    this.setLayout(table, model, perm ?? identity(model.n), this.currentHidden(table));
    const now = this.currentPerm(table, model);
    const name = nameOf(model, col);
    this.announce(perm ? `${name} moved to column ${now.indexOf(col) + 1} of ${model.n}` : "Columns back in the table's own order");
  }

  // ---- the menu and the keys ----

  /** Hide or show these columns, and say so. */
  private setHidden(table: HTMLTableElement, model: Model, cols: readonly number[], hide: boolean) {
    const next = withHidden(this.currentHidden(table), cols, hide, model.locked, model.n);
    if (!next) { this.announce("At least one column stays shown"); return; }
    this.clearSelection();
    this.setLayout(table, model, this.currentPerm(table, model), next);
    const what = cols.length === 1 ? nameOf(model, cols[0]) : `${cols.length} columns`;
    this.announce(`${what} ${hide ? "hidden" : "shown"}`);
  }

  moves(table: HTMLTableElement, col: number, model: Model): Moves {
    const perm = this.currentPerm(table, model);
    const hidden = this.currentHidden(table);
    const spans = this.spans(table);
    const from = perm.indexOf(col);
    const go = (to: number, step: -1 | 1) => nearestValidMove(perm, from, to, spans, model.locked, step);
    // a step left or right passes the hidden columns by
    const shown = (v: number) => !hidden.has(perm[v]);
    let prev = from - 1;
    while (prev >= 0 && !shown(prev)) prev--;
    let after = from + 1;
    while (after < perm.length && !shown(after)) after++;
    const sel = this.selected?.table === table && this.selected.cols.has(col) ? [...this.selected.cols] : [col];
    const hideNext = withHidden(hidden, sel, true, model.locked, model.n);
    return {
      table,
      th: model.leaf[col]!,
      name: sel.length > 1 ? `${sel.length} columns` : nameOf(model, col),
      count: sel.length,
      custom: !isIdentity(perm),
      left: prev >= 0 ? go(prev, -1) : null,
      right: after < perm.length ? go(after + 1, 1) : null,
      start: go(0, 1),
      end: go(perm.length, -1),
      commit: (next: number[] | null) => this.commit(table, model, col, next),
      hide: hideNext ? () => this.setHidden(table, model, sel, true) : null,
      hidden: perm.filter((c) => hidden.has(c)).map((c) => ({ name: nameOf(model, c), show: () => this.setHidden(table, model, [c], false) })),
      showAll: () => this.setHidden(table, model, [...hidden], false),
    };
  }

  /** The table's columns for the chooser, in the order they read — or null
   *  for a table whose columns stay as they are. */
  columns(table: HTMLTableElement): ColumnChoice[] | null {
    const model = table.isConnected ? this.model(table) : null;
    if (!model) return null;
    const hidden = this.currentHidden(table);
    return this.currentPerm(table, model)
      .filter((c) => model.movable[c] || model.locked.has(c))
      .map((c) => ({ col: c, name: nameOf(model, c), hidden: hidden.has(c), locked: model.locked.has(c) }));
  }

  /** The chooser's tick: show or hide one column (or several). */
  choose(table: HTMLTableElement, cols: readonly number[], hide: boolean) {
    const model = this.model(table);
    if (model) this.setHidden(table, model, cols, hide);
  }

  /** Every column shown and in its own place. */
  resetTable(table: HTMLTableElement) {
    const model = this.model(table);
    if (!model) return;
    this.setLayout(table, model, identity(model.n), new Set());
    this.announce("Every column shown, in the table's own order");
  }

  // ---- heads picked together (Ctrl / Shift + click), as in a spreadsheet ----

  private paintSelection(on: boolean) {
    const sel = this.selected;
    const model = sel ? this.model(sel.table) : null;
    if (!sel || !model) return;
    for (const c of sel.cols) model.leaf[c]?.toggleAttribute("data-col-selected", on);
  }

  private clearSelection() {
    this.paintSelection(false);
    this.selected = null;
  }

  /** Ctrl+click adds or takes a head off the selection; Shift+click picks the run from the last one. */
  private select(table: HTMLTableElement, model: Model, col: number, range: boolean) {
    if (this.selected?.table !== table) { this.clearSelection(); this.selected = { table, cols: new Set(), anchor: col }; }
    const sel = this.selected!;
    this.paintSelection(false);
    if (range) {
      const perm = this.currentPerm(table, model);
      const [a, b] = [perm.indexOf(sel.anchor), perm.indexOf(col)].sort((x, y) => x - y);
      for (let v = a; v <= b; v++) if (model.movable[perm[v]]) sel.cols.add(perm[v]);
    } else {
      if (sel.cols.has(col)) sel.cols.delete(col); else sel.cols.add(col);
      sel.anchor = col;
    }
    this.paintSelection(true);
    if (sel.cols.size === 0) this.selected = null;
    else this.announce(`${sel.cols.size} column${sel.cols.size === 1 ? "" : "s"} selected — right-click to hide`);
  }

  /** Escape while dragging cancels the drag — and only that (not a dialog under it). */
  private onEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.drag) return;
    e.preventDefault();
    e.stopPropagation();
    this.endDrag(false);
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.selected) { this.clearSelection(); return; }
    if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    const h = this.movableHead(e, FIELD);
    if (!h) return;
    const m = this.moves(h.table, h.col, h.model);
    e.preventDefault();
    const next = e.key === "ArrowLeft" ? m.left : m.right;
    if (next) m.commit(next);
  };

  /** The movable head an event is on (not one of its own controls, nor a
   *  table shown as cards), with its column and its table's model. */
  private movableHead(e: Event, skip: string) {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest(skip)) return null;
    const head = headOf(target);
    if (!head || head.table.getAttribute("data-cards") === "on") return null;
    const hc = this.headCol(head.table, head.th);
    return hc ? { ...head, ...hc } : null;
  }

  /** The head's column and its table's model, when the column can move. */
  private headCol(table: HTMLTableElement, th: Cell): { col: number; model: Model } | null {
    const model = this.model(table);
    const col = model ? model.leaf.indexOf(th) : -1;
    return model && col >= 0 && model.movable[col] ? { col, model } : null;
  }

  private onMenu = (e: MouseEvent) => {
    if (e.defaultPrevented || e.shiftKey) return;
    const h = this.movableHead(e, FIELD);
    if (!h) return;
    if (this.selected && (this.selected.table !== h.table || !this.selected.cols.has(h.col))) this.clearSelection();
    this.openMenu(e, this.moves(h.table, h.col, h.model));
  };

  // ---- dragging a head ----

  /** A head that moves wears the grab hand. */
  private lastOver: Element | null = null;
  private onOver = (e: PointerEvent) => {
    if (e.pointerType === "touch" || this.drag) return;
    const target = e.target instanceof Element ? e.target : null;
    const head = headOf(target);
    if (!head || head.th === this.lastOver || !hydrated(head.table)) return;
    this.lastOver = head.th;
    head.th.toggleAttribute("data-col-move", !!this.headCol(head.table, head.th));
  };

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.drag) return;
    const h = this.movableHead(e, OWN_PRESS);
    // a press anywhere else lets the picked heads go
    if (!h) {
      if (this.selected && !(e.target instanceof Element && e.target.closest(".menu-panel, .col-chooser"))) this.clearSelection();
      return;
    }
    const { table, col, model } = h;
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      e.preventDefault();
      swallowClick(400);
      this.select(table, model, col, e.shiftKey && this.selected?.table === table);
      // a Shift + click would also select the heads' text
      window.getSelection()?.removeAllRanges();
      return;
    }
    this.clearSelection();
    if (e.pointerType === "touch") return;
    this.drag = {
      table, model, col, perm: this.currentPerm(table, model), spans: [], box: document.documentElement,
      x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false, src: [], next: null, scroll: 0, frame: 0,
    };
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onCancel);
    window.addEventListener("keydown", this.onEscape, true);
  };

  private onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.on) {
      const dx = Math.abs(e.clientX - d.x0);
      const dy = Math.abs(e.clientY - d.y0);
      if (dy > 12 && dy > dx) { this.endDrag(false); return; }
      if (dx < MOVE_PX) return;
      this.beginDrag();
    }
    e.preventDefault();
    // drawn once a frame, however fast the pointer reports
    if (!d.frame) d.frame = requestAnimationFrame(() => { d.frame = 0; this.track(); });
  };

  private onUp = () => {
    const d = this.drag;
    if (!d) return;
    // the click a drag ends with is not a click on the head
    if (d.on) swallowClick(300);
    this.endDrag(d.on);
  };

  private onCancel = () => this.endDrag(false);

  private beginDrag() {
    const d = this.drag!;
    d.on = true;
    d.box = this.frameOf(d.table);
    for (const sec of sectionsOf(d.table)) {
      const read = this.read(d.table, Array.from(sec.rows));
      d.spans.push(...spansOf(read));
      read.nats.forEach((cells, r) => cells.forEach((c, i) => { if (read.starts[r][i] === d.col && spanOf(c) === 1) d.src.push(c); }));
    }
    for (const c of d.src) c.classList.add("col-drag-src");
    document.documentElement.classList.add("col-dragging");
    window.getSelection()?.removeAllRanges();
    d.ghost = document.createElement("div");
    d.ghost.className = "col-ghost";
    d.ghost.textContent = nameOf(d.model, d.col);
    d.bar = document.createElement("div");
    d.bar.className = "col-drop";
    d.bar.setAttribute("aria-hidden", "true");
    d.ghost.setAttribute("aria-hidden", "true");
    document.body.append(d.ghost, d.bar);
  }

  private frameOf(table: HTMLTableElement): HTMLElement {
    let el = table.parentElement;
    while (el && el !== document.body) {
      const o = getComputedStyle(el).overflowX;
      if (o === "auto" || o === "scroll") return el;
      el = el.parentElement;
    }
    return document.documentElement;
  }

  /** Where the dragged head would land, drawn as a bar between two heads. */
  private track() {
    const d = this.drag;
    if (!d?.on || !d.ghost || !d.bar) return;
    const { model, perm } = d;
    const hidden = this.currentHidden(d.table);
    const rects = perm.map((c) => {
      const cell = model.leaf[c]!;
      const r = cell.getBoundingClientRect();
      if (cell.colSpan <= 1) return { left: r.left, right: r.right };
      // a head narrowed over hidden columns: its shown columns only
      const shown = Array.from({ length: spanOf(cell) }, (_, i) => model.leafStart[c] + i).filter((x) => !hidden.has(x));
      const w = r.width / cell.colSpan;
      const k = Math.max(0, shown.indexOf(c));
      return { left: r.left + w * k, right: r.left + w * (k + 1) };
    });
    let to = perm.length;
    for (let v = 0; v < rects.length; v++) {
      const r = rects[v];
      if (r.right - r.left < 1) continue;
      if (d.x < (r.left + r.right) / 2) { to = v; break; }
    }
    const from = perm.indexOf(d.col);
    const same = to === from || to === from + 1;
    const next = same ? null : moveColumn(perm, from, to);
    const ok = !next || orderValid(next, d.spans, model.locked);
    d.next = ok ? next : null;

    const frame = d.box;
    const fr = frame === document.documentElement ? { left: 0, right: innerWidth, top: 0, bottom: innerHeight } : frame.getBoundingClientRect();
    const tr = d.table.getBoundingClientRect();
    const hr = d.table.tHead!.getBoundingClientRect();
    const visible = rects.filter((r) => r.right - r.left >= 1);
    const x = to < perm.length ? rects[to].left : (visible[visible.length - 1]?.right ?? tr.right);
    const top = Math.max(hr.top, fr.top, 0);
    const bottom = Math.min(tr.bottom, fr.bottom, innerHeight);
    d.bar.style.left = `${Math.round(Math.min(Math.max(x, fr.left), fr.right) - 1.5)}px`;
    d.bar.style.top = `${Math.round(top)}px`;
    d.bar.style.height = `${Math.max(0, Math.round(bottom - top))}px`;
    d.bar.toggleAttribute("data-bad", !ok);
    d.bar.toggleAttribute("hidden", same);
    d.ghost.style.transform = `translate(${Math.round(d.x + 14)}px, ${Math.round(d.y + 14)}px)`;
    d.ghost.toggleAttribute("data-bad", !ok);

    // near the frame's edge, the sheet scrolls sideways under the head
    const speed = d.x < fr.left + EDGE_PX ? -Math.ceil((fr.left + EDGE_PX - d.x) / 4) : d.x > fr.right - EDGE_PX ? Math.ceil((d.x - (fr.right - EDGE_PX)) / 4) : 0;
    d.scroll = frame === document.documentElement ? 0 : speed;
    if (d.scroll && !d.frame) {
      d.frame = requestAnimationFrame(() => {
        d.frame = 0;
        if (this.drag !== d || !d.scroll) return;
        frame.scrollLeft += d.scroll;
        this.track();
      });
    }
  }

  private endDrag(drop: boolean) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onCancel);
    window.removeEventListener("keydown", this.onEscape, true);
    if (d.frame) cancelAnimationFrame(d.frame);
    for (const c of d.src) c.classList.remove("col-drag-src");
    d.ghost?.remove();
    d.bar?.remove();
    document.documentElement.classList.remove("col-dragging");
    if (drop && d.on && d.next) this.commit(d.table, d.model, d.col, d.next);
  }
}
