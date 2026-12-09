import { formatDateTime } from "./format";
import { recordsShift } from "./recordingSlot";

// The guard against a file counted twice — the plant's daily production
// report (Excel) and a production sheet's photo on the Plan Tracker, a plan
// workbook on the Orders Registry, both lines alike. Two things hold it:
//
//   1. The file itself. Every file saved from is kept by the SHA-256 of its
//      bytes (ImportFile): picked again, the screen says who saved from it
//      and when, before anything is saved.
//   2. What the day already holds. A report's or a photo's line ADDS pieces
//      to the Daily log, so the same line saved twice counts twice — whatever
//      the file is called, and whether the pieces came from a file or were
//      typed on the Floor. So a line only brings the day's total for its
//      order, item and stage up to the report's figure ("missing"): saved
//      again it adds nothing, and a report half saved is finished from the
//      same file. Adding on top of what the day holds ("add") is a choice
//      made on purpose — and on a file already saved from, an admin's alone.
//
// The plans and a department's attendance replace what was there, so the
// same file twice changes nothing; the file's row still says it was in.

export const IMPORT_KINDS = ["daily-sheet", "photo", "plan", "report"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

/** A SHA-256 as the app keeps it: 64 lower-case hex digits. */
export const isSha256 = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);

/** A file as a save names it: its bytes' SHA-256 as the read gave it, its
 *  name and size, and the row this popup's earlier save already made of it. */
export interface ImportFileRef {
  sha256: string;
  name: string;
  size: number;
  importId: number | null;
}

/** A save's file, held to its shape — null when it names no real hash. */
export function importFileRef(x: unknown): ImportFileRef | null {
  const o = x && typeof x === "object" ? (x as Record<string, unknown>) : null;
  if (!o || !isSha256(o.sha256)) return null;
  const size = Number(o.size);
  const id = Number(o.importId);
  return {
    sha256: o.sha256,
    name: String(o.name ?? "").slice(0, 200),
    size: Number.isInteger(size) && size >= 0 ? size : 0,
    importId: Number.isInteger(id) && id > 0 ? id : null,
  };
}

/** An earlier save from the same file, as the screens say it. */
export interface PriorImport {
  id: number;
  atISO: string;
  by: string | null;
  /** What it was saved as: the report's day, the plan and its month. */
  about: string | null;
  lines: number;
  again: boolean;
}

/** "24 Nov 14:05 by Ali — the report of 2026-11-23 · 42 lines". */
export function priorWords(p: PriorImport, now: Date = new Date()): string {
  return `${formatDateTime(p.atISO, now)} by ${p.by?.trim() || "someone"}${p.about ? ` — ${p.about}` : ""}${p.lines > 0 ? ` · ${p.lines} line${p.lines === 1 ? "" : "s"}` : ""}`;
}

/** What a line does with the pieces its day already holds: only what is
 *  missing up to the report's figure, or all of it on top. */
export type OnDay = "missing" | "add";
export const onDayOf = (x: unknown): OnDay => (x === "add" ? "add" : "missing");

/** Why lines may not go on top of what the day holds — null when they may.
 *  A file already saved from is added again by an admin alone. */
export function addOnTopRefusal(prior: readonly PriorImport[], o: { isAdmin: boolean; onDay: OnDay }, what = "file", now: Date = new Date()): string | null {
  if (o.onDay !== "add" || prior.length === 0 || o.isAdmin) return null;
  return `This ${what} was already saved from (${priorWords(prior[0], now)}) — only an admin adds its lines on top again. Untick "Add on top": what the day does not hold yet is still added.`;
}

// ------------------------------------------------------------ the day's pieces

/** What a line records on, on its day: one order (`mo`), or a BOM's orders
 *  (`bom`, with the open ones in `mos`) — one item at one stage. */
export interface DayScope {
  dayISO: string;
  dept: string;
  item: string;
  mo?: string | null;
  bom?: string | null;
  mos?: readonly string[];
}

/** The Daily log's pieces of a day, summed by order, item and stage. */
export interface DayRecordedRow {
  dayISO: string;
  dept: string;
  item: string;
  mo: string | null;
  bom: string;
  /** The shift the pieces were recorded on (S9 | S11), null on a delivery or an older row. */
  shift: string | null;
  qty: number;
}

/** The lines that share a day's total: the same order (or BOM), item, stage and day. */
export const dayGroupKey = (s: DayScope): string => [s.dayISO, s.dept, s.item, s.mo ? `mo:${s.mo}` : `bom:${s.bom ?? ""}`].join("|");

/** Whether a Daily log row counts towards a line's day total. */
const inScope = (r: Pick<DayRecordedRow, "mo" | "bom">, s: DayScope): boolean => (s.mo ? r.mo === s.mo : (!!s.bom && r.bom === s.bom) || (!!r.mo && !!s.mos?.includes(r.mo)));

/** The shift a line's day total is read on: the one its save goes on (S9 | S11) for production —
 *  none for a delivery, which carries none; undefined (the whole day) while none is picked. */
export const shiftOfLine = (dept: string, shift: string | null | undefined): string | null | undefined =>
  shift === undefined ? undefined : recordsShift(dept) ? shift : null;

/** The pieces the day (on `shift`, when one is given) already holds for a line — corrections taken
 *  off, never below 0. A night shift's sheet is not judged against the day shift's records. */
export function recordedOn(rows: readonly DayRecordedRow[], s: DayScope, shift?: string | null): number {
  const on = shiftOfLine(s.dept, shift);
  let n = 0;
  for (const r of rows) if (r.dayISO === s.dayISO && r.dept === s.dept && r.item === s.item && inScope(r, s) && (on === undefined || r.shift === on)) n += r.qty;
  return Math.max(0, Math.round(n * 1000) / 1000);
}

/** Two lines of different groups that land on the same orders: an MO and its own BOM. */
const overlaps = (a: DayScope, b: DayScope): boolean => {
  if (a.dayISO !== b.dayISO || a.dept !== b.dept || a.item !== b.item) return false;
  const [mo, bom] = a.mo ? [a, b] : [b, a];
  if (!mo.mo || bom.mo) return false;
  return (!!bom.bom && mo.bom === bom.bom) || !!bom.mos?.includes(mo.mo);
};

export interface TopUpLine {
  key: string;
  scope: DayScope;
  qty: number;
}

/** What a line does on Save. */
export interface TopUp {
  /** The pieces it adds — 0 when the day already holds them. */
  add: number;
  /** What the day held for its group before this save. */
  held: number;
  /** What the day must hold for its scope when it is written — judged again
   *  under the order's lock, so two people saving the same report at once
   *  cannot both add. Null: not judged (on top, or a figure the app cannot
   *  tell exactly). */
  holds: number | null;
}

/** The top-up of a save, line by line. The day's total for a group — an
 *  order's (or a BOM's) item at a stage — is brought up to the report's own
 *  total for it: the lines being saved and those `done` (saved from this same
 *  file a moment ago, already in the day's figure). `plan` says what the next
 *  line adds; `wrote` counts it once it is written — a line refused leaves
 *  the others' figures as they are. */
export function createTopUp(lines: readonly TopUpLine[], done: readonly Pick<TopUpLine, "scope" | "qty">[], held: (s: DayScope) => number, mode: OnDay) {
  const groups = new Map<string, { held: number; missing: number; running: number }>();
  if (mode === "missing") {
    const total = new Map<string, number>();
    for (const l of [...lines, ...done]) total.set(dayGroupKey(l.scope), (total.get(dayGroupKey(l.scope)) ?? 0) + Math.max(0, l.qty));
    for (const l of lines) {
      const g = dayGroupKey(l.scope);
      if (groups.has(g)) continue;
      const h = held(l.scope);
      groups.set(g, { held: h, missing: Math.max(0, (total.get(g) ?? 0) - h), running: h });
    }
  }
  // what this save has written so far, to tell what a later line's scope holds
  const written: { scope: DayScope; qty: number }[] = [];
  return {
    plan(l: TopUpLine): TopUp {
      const g = groups.get(dayGroupKey(l.scope));
      if (!g) return { add: Math.max(0, l.qty), held: mode === "missing" ? 0 : held(l.scope), holds: null };
      const others = written.filter((w) => dayGroupKey(w.scope) !== dayGroupKey(l.scope) && overlaps(w.scope, l.scope));
      // an order's own figure after its BOM was spread in this save: the app cannot tell how much landed on it
      const unsure = !!l.scope.mo && others.length > 0;
      return { add: Math.min(Math.max(0, l.qty), g.missing), held: g.held, holds: unsure ? null : g.running + others.reduce((n, w) => n + w.qty, 0) };
    },
    wrote(l: TopUpLine, add: number): void {
      if (add <= 0) return;
      written.push({ scope: l.scope, qty: add });
      const g = groups.get(dayGroupKey(l.scope));
      if (g) {
        g.missing = Math.max(0, g.missing - add);
        g.running += add;
      }
    },
  };
}

/** Every line's top-up when each is written as planned — what the popup shows before Save. */
export function topUpLines(lines: readonly TopUpLine[], done: readonly Pick<TopUpLine, "scope" | "qty">[], held: (s: DayScope) => number, mode: OnDay): Map<string, TopUp> {
  const t = createTopUp(lines, done, held, mode);
  const out = new Map<string, TopUp>();
  for (const l of lines) {
    const p = t.plan(l);
    out.set(l.key, p);
    t.wrote(l, p.add);
  }
  return out;
}

/** What a line says of the pieces its day already holds — null when it holds none. */
export function topUpWords(qty: number, t: TopUp | undefined, mode: OnDay): string | null {
  if (!t || t.held <= 0) return null;
  if (mode === "add") return `The day already holds ${t.held} — these ${qty} go on top (${t.held + qty} in all).`;
  if (t.add <= 0) return `Already on the Daily log for this day (${t.held}) — nothing is added.`;
  if (t.add >= qty) return null;
  return `The day already holds ${t.held} — only the ${t.add} missing ${t.add === 1 ? "is" : "are"} added.`;
}

/** What the Daily log row says of it — null when the day held nothing. */
export function topUpNote(qty: number, t: TopUp, mode: OnDay): string | null {
  if (t.held <= 0) return null;
  if (mode === "add") return `added on top of the day's ${t.held} (chosen at import)`;
  return t.add < qty ? `the day already held ${t.held}: ${t.add} of the report's ${qty} added` : null;
}

/** The moved-meanwhile refusal of a top-up judged under the order's lock. */
export const dayMovedRefusal = (was: number, now: number): string =>
  `The day's figure is now ${now}, not ${was} — someone recorded meanwhile. Nothing was saved for this line: save it again.`;
