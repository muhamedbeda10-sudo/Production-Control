// close-out log — pure helpers shared by the server and the form.

import { formatDate } from "./format";
import type { EntryMaterialState } from "./moMaterial";

/** The product names as the ERP's FG codes call them — a dropdown, not a
 *  constraint: anything typed is kept. */
export const CLOSEOUT_PRODUCTS = ["Tank", "Top Cover", "Core Frame", "Encloser", "Cable Box", "Conservator"] as const;

/** Where a close attempt stands. The clerk enters the row as "MO to be close";
 *  the planner ticks it Done (✓) or Cancelled (✗). Older rows may carry other
 *  words (Pending, Blocked, an imported sheet's own) — those are kept as they are. */
export const CLOSEOUT_OPEN_STATUS = "MO to be close";
export const CLOSEOUT_DONE_STATUS = "Done";
export const CLOSEOUT_CANCELLED_STATUS = "Cancelled";
export const CLOSEOUT_STATUSES = [CLOSEOUT_OPEN_STATUS, CLOSEOUT_DONE_STATUS, CLOSEOUT_CANCELLED_STATUS] as const;

export type CloseoutTone = "ok" | "warn" | "bad" | "muted";

/** The words statusTone reads, lower-case; anything else is "muted". "ok" and
 *  "bad" are the finished tones — a row under them waits on nobody
 *  (waitsOnSomeone). */
const CANCELLED_WORDS = ["cancelled", "canceled"] as const;

export const STATUS_TONE_WORDS: { readonly [T in Exclude<CloseoutTone, "muted">]: readonly string[] } = {
  ok: ["done", "closed"],
  warn: ["pending"],
  bad: ["blocked", ...CANCELLED_WORDS],
};

/** How a status reads at a glance: green when done, amber while pending,
 *  red when it will not close, grey while it is still just queued. */
const normStatus = (status: string | null | undefined): string => (status ?? "").trim().toLowerCase();

export function statusTone(status: string | null | undefined): CloseoutTone {
  const s = normStatus(status);
  if (STATUS_TONE_WORDS.ok.includes(s)) return "ok";
  if (STATUS_TONE_WORDS.warn.includes(s)) return "warn";
  if (STATUS_TONE_WORDS.bad.includes(s)) return "bad";
  return "muted";
}

export function isDoneStatus(status: string | null | undefined): boolean {
  return statusTone(status) === "ok";
}

export function isCancelledStatus(status: string | null | undefined): boolean {
  return (CANCELLED_WORDS as readonly string[]).includes(normStatus(status));
}

/** Still waiting on someone — neither Done nor Blocked / Cancelled: an MO to
 *  type, or an MO to close on the ERP and tick here. */
export function waitsOnSomeone(status: string | null | undefined): boolean {
  const tone = statusTone(status);
  return tone === "muted" || tone === "warn";
}

/** Still just queued — "MO to be close", however the sheet spelled it. */
export function isOpenStatus(status: string | null | undefined): boolean {
  return normStatus(status) === CLOSEOUT_OPEN_STATUS.toLowerCase();
}

/** Why a row may not be cancelled yet: it is cancelled only with its reason
 *  written down as a note first. */
export const CANCEL_NEEDS_NOTE = "Add a note with the reason first — a row is cancelled only with a note.";

/** Moving rows to `next` cancels at least one of them that is not cancelled
 *  already — refused while none of the rows carries a note. */
export function cancelsOpenRow(next: string, prevStatuses: readonly string[]): boolean {
  return isCancelledStatus(next) && prevStatuses.some((p) => !isCancelledStatus(p));
}

/** The notes that say something about the row — a person's. The log's own
 *  trail (`auto`: who typed its MO, a row lowered with its closing) is no
 *  reason to cancel a row. */
export function reasonNotes<T extends { auto?: boolean }>(notes: readonly T[]): T[] {
  return notes.filter((n) => !n.auto);
}

/** The note the log keeps when a person types, changes or empties a row's
 *  ERP MO — null when nothing changed. */
export function moTypedNote(by: string | null | undefined, from: string, to: string): string | null {
  const a = from.trim().toUpperCase();
  const b = to.trim().toUpperCase();
  if (a === b) return null;
  const who = by?.trim() || "Someone";
  if (!a) return `${who} typed the MO ${b} by hand.`;
  if (!b) return `${who} took the MO ${a} off the row.`;
  return `${who} changed the MO by hand: ${a} → ${b}.`;
}

/** The screen's ✗ (and the form's Cancelled) wait for a note on a row not cancelled yet. */
export function cancelLocked(status: string | null | undefined, noteCount: number): boolean {
  return !isCancelledStatus(status) && noteCount === 0;
}

/** the ERP's error text names the item in [BRACKETS] first — pull that out so a
 *  note can show the blocked item without the whole sentence. */
export function blockedItem(text: string | null | undefined): string | null {
  const m = /^\s*\[([^\]]+)\]/.exec(text ?? "");
  return m ? m[1] : null;
}

/** One note on a row, and when. */
export interface CloseoutNoteView {
  id: number;
  text: string;
  atISO: string;
  by: string | null;
  blockedItem: string | null;
  /** The log's own trail (who typed its MO, a row lowered with its closing) — not a reason to cancel the row. */
  auto?: boolean;
}

export interface CloseoutEntryView {
  id: number;
  dateISO: string;
  soi: string | null;
  fgCode: string;
  product: string;
  closeoutMo: string;
  qty: number;
  status: string;
  tone: CloseoutTone;
  done: boolean;
  /** When the status was moved to Done — the day the dashboard counts the close on. */
  doneAtISO: string | null;
  /** The row's last change as the page drew it — an edit saved from an older
   *  page is refused rather than undoing what was done since. */
  version: string;
  recordedBy: string | null;
  /** Who recorded the row: the name on the closing it was born from (a split
   *  row reads its root's), or on an old typed / imported row its own. Null
   *  when the closing is gone. recordedBy is whoever changed the row LAST. */
  by: string | null;
  /** delivered (a transformer's) | painting (an LV row's; a transformer's
   *  before 24 Nov 2026) | shotblast (the core's, before then) — the closing
   *  that wrote the row, which starts with no MO; manual | import only on old
   *  rows from before the log was fed by the closings. */
  source: string;
  /** The FG-CODE was composed (part code + BOM), not copied from an earlier
   *  row — check it before booking. */
  fgGuessed: boolean;
  /** TR (transformers) or LV (panels) — the tab shows both. */
  line: string;
  /** The row this one was split from, or null. */
  splitFromId: number | null;
  /** The planner's MO of the closing the row was born from, when it still
   *  links to one. */
  mo: string | null;
  /** The transformer (or panel) BOM the row is for — see closeoutRowBom. */
  bom: CloseoutRowBom;
  /** The component (TN, TC, CF …) of the closing the row was born from — the
   *  🧱 key with the order's MO; null when no closing names it. */
  item?: string | null;
  /** The 🧱 of the row's order and component (green every BOM material set,
   *  yellow some, red none) — read only for whom the Plan Tracker's 🧱 is on;
   *  null when the row names no order or component with a material part. */
  material?: EntryMaterialState | null;
  /** Newest first. */
  notes: CloseoutNoteView[];
}

/** A row's BOM and how it is known: from the closing that wrote the row
 *  (exact), from the SOI's order in the registry, or — when the registry has
 *  no order for the SOI — read off the FG-CODE's suffix, which is the BOM for
 *  a tank but the part's own drawing code for a top cover or core frame.
 *  An SOI with several BOMs that the FG-CODE does not pick between lists
 *  them all. */
export interface CloseoutRowBom {
  boms: string[];
  via: "closing" | "soi" | "fg" | null;
}

// ---- filters: narrowing the day's rows on the page ----

export const CLOSEOUT_NOTE_FILTERS = { all: "Notes: any", with: "With notes", without: "No notes" } as const;
export type CloseoutNoteFilter = keyof typeof CLOSEOUT_NOTE_FILTERS;

export const CLOSEOUT_MO_FILTERS = { all: "MO: any", missing: "Needs MO", has: "Has MO", guessed: "Check FG-CODE" } as const;
export type CloseoutMoFilter = keyof typeof CLOSEOUT_MO_FILTERS;

/** Whether a row has been closed in the ERP yet. The status select matches ONE
 *  status exactly; this is the reading the planner actually works from —
 *  "what is still open" is every status that is not a closing, whichever of
 *  them it happens to be. */
export const CLOSEOUT_CLOSED_FILTERS = { all: "Closing: any", open: "Not closed", done: "Done" } as const;
export type CloseoutClosedFilter = keyof typeof CLOSEOUT_CLOSED_FILTERS;

export interface CloseoutFilters {
  /** Matches SOI, FG-CODE, MO#, product, who recorded the row and every note — case-insensitive, any part. */
  q: string;
  product: string; // "" = any
  status: string; // "" = any
  notes: CloseoutNoteFilter;
  /** Rows born from a closing that still wait for the ERP's MO, or whose FG-CODE was guessed. */
  mo: CloseoutMoFilter;
  /** Closed in the ERP, still open, or both. */
  closed: CloseoutClosedFilter;
  /** "" = both product lines, else TR or LV. */
  line: string;
}

export const EMPTY_CLOSEOUT_FILTERS: CloseoutFilters = { q: "", product: "", status: "", notes: "all", mo: "all", closed: "all", line: "" };

/** The Close-out log's filters as this browser kept them (JSON), laid over the
 *  tab's defaults — the log reopens on the filters last left on it, like
 *  every other tab. Anything unreadable, unknown or of the wrong kind falls
 *  back to the default for that filter, so a stale or hand-edited value can
 *  never leave the table on a filter its bar cannot show. */
export function parseStoredCloseoutFilters(raw: string | null, fallback: CloseoutFilters): CloseoutFilters {
  if (!raw) return fallback;
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return fallback; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return fallback;
  const o = v as Record<string, unknown>;
  const str = (k: "q" | "product" | "status", max: number) => (typeof o[k] === "string" ? (o[k] as string).slice(0, max) : fallback[k]);
  const pick = <K extends string>(x: unknown, allowed: Record<K, unknown>, d: K): K => (typeof x === "string" && Object.hasOwn(allowed, x) ? (x as K) : d);
  return {
    q: str("q", 200),
    product: str("product", 200),
    // a Done status kept by an older visit shows nothing here any more (the closed rows are the Daily log's): lifted
    status: isDoneStatus(str("status", 100)) ? fallback.status : str("status", 100),
    notes: pick(o.notes, CLOSEOUT_NOTE_FILTERS, fallback.notes),
    mo: pick(o.mo, CLOSEOUT_MO_FILTERS, fallback.mo),
    closed: pick(o.closed, CLOSEOUT_CLOSED_FILTERS, fallback.closed),
    line: o.line === "" || o.line === "TR" || o.line === "LV" ? o.line : fallback.line,
  };
}

/**
 * The BOM inside an FG code.
 *
 * the ERP's finished-good code is the part code and the BOM joined —
 * "FB-022-14003E11M11" is the tank of 14003E11M11. It is how the mirror
 * composes a code for a closing and how the office's sheet writes them, so
 * the BOM can be read back off any row instead of being stored a second time
 * and drifting from it. Every one of the rows logged so far parses.
 *
 * "" when the code does not follow the convention — those rows group together
 * rather than being guessed at.
 */
// ---- rows that are the SAME closing ----

/**
 * What makes two close-out rows the same thing.
 *
 * The tab writes one row per closing recorded in the daily log, so painting
 * the same order three times in a day leaves three rows that read identically
 * — the office then types the ERP's MO into each and closes one MO three times.
 * They belong on one line, summed.
 *
 * The MO is PART of the key, and has to be: rows sharing a day, an SOI and a
 * finished good very often carry DIFFERENT Close-out MOs (one tranche booked
 * against SF01/MO/16312, the next against 16323), and those are two closings
 * that must never be added together. So is the status — a row still to close
 * and one already Done are not one line, however alike they read.
 *
 * The day is NOT part of the key once the row carries its MO: the same Close-out
 * MO painted on Saturday and again on Sunday is one MO to close, so its
 * closings add up whatever day each was recorded. A row still waiting for its
 * MO keeps its day — closings of different days may yet be booked against
 * different MOs.
 */
export function closeoutSameKey(e: Pick<CloseoutEntryView, "dateISO" | "soi" | "fgCode" | "product" | "closeoutMo" | "status"> & { line?: string }): string {
  return [
    e.line ?? "",
    e.closeoutMo.trim() ? "" : e.dateISO,
    (e.soi ?? "").trim().toUpperCase(),
    e.fgCode.trim().toUpperCase(),
    e.product.trim().toLowerCase(),
    e.closeoutMo.trim().toUpperCase(),
    e.status.trim().toLowerCase(),
  ].join("|");
}

/** The rows with one SOI drawn together: each SOI holds the place of its
 *  first row and its other rows (another day, another item) follow right
 *  under it, in their own order. Rows with no SOI stay where they were. */
export function clusterBySoi(entries: readonly CloseoutEntryView[]): CloseoutEntryView[] {
  const key = (e: CloseoutEntryView) => (e.soi ?? "").trim().toUpperCase();
  const bySoi = new Map<string, CloseoutEntryView[]>();
  for (const e of entries) {
    const k = key(e);
    if (!k) continue;
    const list = bySoi.get(k);
    if (list) list.push(e); else bySoi.set(k, [e]);
  }
  if (bySoi.size === 0 || [...bySoi.values()].every((l) => l.length === 1)) return [...entries];
  const out: CloseoutEntryView[] = [];
  const done = new Set<string>();
  for (const e of entries) {
    const k = key(e);
    if (!k) { out.push(e); continue; }
    if (done.has(k)) continue;
    done.add(k);
    out.push(...bySoi.get(k)!);
  }
  return out;
}

/** The rows of one closing, as the log draws them. */
export interface CloseoutGroup {
  key: string;
  /** In the order they were given — a group of one is an ordinary row. */
  rows: CloseoutEntryView[];
  /** What the group closed in total. */
  qty: number;
}

/** Fold the rows that are the same closing onto one line, keeping the order
 *  they arrived in (the first row of a group holds its place). */
/** The rows in the order the log draws them: a row split from another sits
 *  right under it (in its own order among the siblings) when that row is on
 *  the screen, and where the sort put it when it is not. */
export function splitRowsUnderParents(entries: readonly CloseoutEntryView[]): CloseoutEntryView[] {
  const ids = new Set(entries.map((e) => e.id));
  const under = new Map<number, CloseoutEntryView[]>();
  for (const e of entries) {
    if (e.splitFromId !== null && ids.has(e.splitFromId)) {
      const list = under.get(e.splitFromId);
      if (list) list.push(e); else under.set(e.splitFromId, [e]);
    }
  }
  if (under.size === 0) return [...entries];
  const out: CloseoutEntryView[] = [];
  const placed = new Set<number>();
  const put = (e: CloseoutEntryView) => {
    if (placed.has(e.id)) return;
    placed.add(e.id);
    out.push(e);
    for (const c of under.get(e.id) ?? []) put(c); // a split of a split follows too
  };
  for (const e of entries) {
    if (e.splitFromId !== null && ids.has(e.splitFromId)) continue; // drawn under its parent
    put(e);
  }
  return out;
}

export function groupCloseoutEntries(entries: readonly CloseoutEntryView[]): CloseoutGroup[] {
  const out: CloseoutGroup[] = [];
  const byKey = new Map<string, CloseoutGroup>();
  for (const e of entries) {
    const key = closeoutSameKey(e);
    let g = byKey.get(key);
    if (!g) {
      byKey.set(key, (g = { key, rows: [], qty: 0 }));
      out.push(g);
    }
    g.rows.push(e);
    g.qty += e.qty;
  }
  return out;
}

export function closeoutRowBom(fgCode: string, closingBom: string | null | undefined, soiBoms: readonly string[]): CloseoutRowBom {
  const norm = (b: string | null | undefined) => (b ?? "").trim().toUpperCase();
  const closing = norm(closingBom);
  if (closing) return { boms: [closing], via: "closing" };
  const fromSoi = [...new Set(soiBoms.map(norm).filter(Boolean))];
  const suffix = bomOfFgCode(fgCode);
  if (fromSoi.length === 1) return { boms: fromSoi, via: "soi" };
  if (fromSoi.length > 1) return { boms: fromSoi.includes(suffix) ? [suffix] : fromSoi, via: "soi" };
  return suffix ? { boms: [suffix], via: "fg" } : { boms: [], via: null };
}

/** The row's BOM as one label — the dashboard's key. Several BOMs the
 *  FG-CODE could not pick between read as one "A / B" entry. */
export function closeoutRowBomLabel(b: CloseoutRowBom): string {
  return b.boms.join(" / ");
}

export function bomOfFgCode(fgCode: string | null | undefined): string {
  const m = /^[A-Za-z]+-\d+-(.+)$/.exec((fgCode ?? "").trim());
  return m ? m[1].trim().toUpperCase() : "";
}

export function filterCloseoutEntries(entries: CloseoutEntryView[], f: CloseoutFilters): CloseoutEntryView[] {
  const q = f.q.trim().toLowerCase();
  return entries.filter((e) => {
    if (f.line && e.line !== f.line) return false;
    if (f.product && e.product !== f.product) return false;
    if (f.status && e.status !== f.status) return false;
    if (f.notes === "with" && e.notes.length === 0) return false;
    if (f.notes === "without" && e.notes.length > 0) return false;
    if (f.mo === "missing" && e.closeoutMo.trim() !== "") return false;
    if (f.mo === "has" && e.closeoutMo.trim() === "") return false;
    if (f.mo === "guessed" && !e.fgGuessed) return false;
    if (f.closed === "open" && e.done) return false;
    if (f.closed === "done" && !e.done) return false;
    if (q) {
      const hay = [e.soi ?? "", e.fgCode, ...e.bom.boms, e.closeoutMo, e.mo ?? "", e.product, e.status, e.by ?? "", ...e.notes.map((n) => n.text)].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** The rows the Closing page lists before its filters: the ones not cancelled —
 *  a cancelled row waits on nobody — unless the Status filter asks for a status
 *  by name (so a cancelled row can still be found, and opened again). */
export function visibleCloseoutEntries<T extends Pick<CloseoutEntryView, "status">>(entries: readonly T[], f: Pick<CloseoutFilters, "status">): T[] {
  return f.status ? [...entries] : entries.filter((e) => !isCancelledStatus(e.status));
}

// ---- the log's period: one day, a from..to range, or every day ----

/** What `?day=` holds: "all", one ISO day, or "2026-09-01..2026-09-28". */
export type CloseoutScope = { kind: "all" } | { kind: "day"; iso: string } | { kind: "range"; from: string; to: string };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function parseCloseoutScope(raw: string, todayISO: string): CloseoutScope {
  const v = raw.trim();
  if (v === "all") return { kind: "all" };
  const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(v);
  if (m) {
    const [from, to] = m[1] <= m[2] ? [m[1], m[2]] : [m[2], m[1]];
    return from === to ? { kind: "day", iso: from } : { kind: "range", from, to };
  }
  return { kind: "day", iso: ISO_DAY.test(v) ? v : todayISO };
}

/** The scope back as the `?day=` value. */
export function closeoutScopeKey(s: CloseoutScope): string {
  return s.kind === "all" ? "all" : s.kind === "day" ? s.iso : `${s.from}..${s.to}`;
}

/** The one day on screen, or null for a range or the whole log. */
export function singleDayOf(dayKey: string): string | null {
  return ISO_DAY.test(dayKey) ? dayKey : null;
}

/** "on Mon 28 Sep", "from Tue 1 Sep to Mon 28 Sep", or "" for every day. */
export function closeoutScopeLabel(dayKey: string, now: Date = new Date()): string {
  if (dayKey === "all") return "";
  const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(dayKey);
  return m ? `from ${formatDate(m[1], now)} to ${formatDate(m[2], now)}` : `on ${formatDate(dayKey, now)}`;
}

// ---- the cards over the log: how much of each item the rows carry ----

export interface CloseoutItemTotal {
  product: string;
  qty: number;
  rows: number;
  /** Of qty, what the ERP has closed. */
  doneQty: number;
  openQty: number;
}

/** Quantity per product over the rows given, in `order` first (the line's
 *  own names), then any other product the rows carry by size. `keep` (the
 *  product filtered to) has its card even with no row left, so the filter is
 *  never on with nothing on screen to show it or take it off. */
export function closeoutItemTotals(entries: readonly Pick<CloseoutEntryView, "product" | "qty" | "done">[], order: readonly string[] = [], keep = ""): CloseoutItemTotal[] {
  const by = new Map<string, CloseoutItemTotal>();
  for (const e of entries) {
    const product = e.product.trim() || "—";
    const t = by.get(product) ?? { product, qty: 0, rows: 0, doneQty: 0, openQty: 0 };
    t.qty += e.qty;
    t.rows += 1;
    if (e.done) t.doneQty += e.qty; else t.openQty += e.qty;
    by.set(product, t);
  }
  if (keep && !by.has(keep)) by.set(keep, { product: keep, qty: 0, rows: 0, doneQty: 0, openQty: 0 });
  const rank = (p: string) => { const i = order.indexOf(p); return i < 0 ? order.length : i; };
  return [...by.values()].sort((a, b) => rank(a.product) - rank(b.product) || b.qty - a.qty || a.product.localeCompare(b.product));
}
