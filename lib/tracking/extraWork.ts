// Extra work (ADR 0090, #689): what the floor made that is on no plan — a part cut again, a repair, a repaint, a part
// made extra, a logo plate — kept with its paper so it is not lost. Its own rows (TrackRow tab `extra`, recorded with
// the paper's other rows), never an input of the engine: no plan progress, no KPI, no figure moves. Shown on the Log's
// Extra work view, its Day summary and Machine output, and the daily Excel file. Pure.
import { EXTRA_KINDS, type ExtraKind } from "@/lib/domain/extraKinds";
import type { Cell } from "./engine";
import { RECORD_STAGES } from "./engine/layout";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { isProductLine, type ProductLine } from "@/lib/domain/lines";
import { formatFigure } from "@/lib/domain/format";
import { MAX_QTY, whenIssues, type FactoryNow, type ShiftName, SHIFT_NAMES } from "./intake";
import type { LogEntry, LogSourceRow } from "./recordingLog";

/** The TrackRow tab extra work is kept under (not an engine input: `INPUT_TABS` leaves it out). */
export const EXTRA_TAB = "extra";
/** What kind of work it was. Rework = a step done again on the same piece (studs, grinding); Scrap = pieces thrown away. */
export { EXTRA_KINDS, type ExtraKind };

/** An extra-work row's columns. */
export const EXTRA_COLS = { date: 0, shift: 1, line: 2, stage: 3, machine: 4, item: 5, qty: 6, kind: 7, mo: 8, note: 9 } as const;

/** An extra-work row as sent (a paper's line that is on no plan). */
export interface ExtraDraft {
  date: string; // YYYY-MM-DD, the shift's start day
  shift: ShiftName | "";
  line: ProductLine | "";
  stage: string;
  machine: string;
  /** what was made, as the paper writes it (GF logo plate, wire mesh) */
  item: string;
  qty: number | null;
  kind: ExtraKind | "";
  /** the order it was done for, when the paper names one (a recut for an MO) */
  mo: string;
  note: string;
  file: number;
}

const TEXT_MAX = 120, NOTE_MAX = 300;
const textIn = (x: unknown, max = TEXT_MAX) => (typeof x === "string" ? x.trim().slice(0, max) : "");

/** An extra-work row as sent, typed field by field (nothing else reaches its cells). */
export function extraDraftOf(x: unknown): ExtraDraft {
  const o = x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
  const line = textIn(o.line).toUpperCase(), kind = EXTRA_KINDS.find((k) => k.toLowerCase() === textIn(o.kind).toLowerCase());
  return {
    date: textIn(o.date, 10), shift: SHIFT_NAMES.find((s) => s === o.shift) ?? "", line: isProductLine(line) ? line : "",
    stage: textIn(o.stage), machine: textIn(o.machine), item: textIn(o.item), qty: typeof o.qty === "number" && Number.isFinite(o.qty) ? o.qty : null,
    kind: kind ?? "", mo: textIn(o.mo), note: textIn(o.note, NOTE_MAX), file: Number.isInteger(o.file) && (o.file as number) >= 0 ? (o.file as number) : -1,
  };
}

/** What blocks an extra-work row, and what only needs a look. */
export function extraIssues(r: ExtraDraft, machines: readonly string[], now: FactoryNow): { block: string[]; warn: string[] } {
  const block: string[] = [], warn: string[] = [];
  whenIssues(r, now, block, warn);
  if (!r.line) block.push("no line (TR, LV or MB)");
  if (!r.stage) block.push("no stage");
  else if (!RECORD_STAGES.includes(r.stage)) block.push("stage not in the list");
  if (!r.item) block.push("no item: what was made");
  if (!r.kind) block.push(`no kind (${EXTRA_KINDS.join(", ")})`);
  if (r.qty === null) block.push("no quantity");
  else if (!Number.isInteger(r.qty) || r.qty <= 0) block.push("quantity must be a whole number above 0");
  else if (r.qty > MAX_QTY) block.push(`quantity above ${formatFigure(MAX_QTY)}`);
  if (r.machine && !machines.includes(r.machine)) warn.push("machine not in the list");
  return { block, warn };
}

/** The row an extra-work draft is kept as; `from` = its paper (else where it came from). */
export function extraCells(r: ExtraDraft, from: string): Cell[] {
  const note = [r.note, from ? `from ${from}` : "typed in the app"].filter(Boolean).join(" · ");
  return [serialOf(r.date) ?? "", r.shift, r.line, r.stage, r.machine, r.item, r.qty ?? "", r.kind, r.mo, note];
}

const text = (c: Cell | undefined) => (c === undefined || c === null ? "" : String(c).trim());

const squeezed = (s: string) => s.replace(/\s+/g, " ").trim();
const whenOf = (cells: readonly Cell[]) => { const d = cells[EXTRA_COLS.date]; return `Extra work ${typeof d === "number" ? isoOf(Math.floor(d)) : ""} ${text(cells[EXTRA_COLS.shift])}`; };
/** What an extra-work row is about (Change history's subject). */
export const extraSubject = (cells: readonly Cell[]): string => squeezed(`${whenOf(cells)} ${text(cells[EXTRA_COLS.item])}`);
/** An extra-work row whole, in words (a review, a card, a line of Change history), its kind with it. */
export const extraWords = (cells: readonly Cell[]): string => {
  const qty = cells[EXTRA_COLS.qty];
  return squeezed(`${whenOf(cells)}: ${typeof qty === "number" ? qty : "?"} × ${text(cells[EXTRA_COLS.item])}, ${extraKindOf(cells)}`);
};
/** An extra-work row's line, when it names one. */
export const extraLineOf = (cells: readonly Cell[]): ProductLine | null => { const l = text(cells[EXTRA_COLS.line]); return isProductLine(l) ? l : null; };

/** An extra-work row's kind, as the screens say it. */
export const extraKindOf = (cells: readonly Cell[]): string => text(cells[EXTRA_COLS.kind]) || "Other";
/** A row's cells with another kind: nothing else of it changes. */
export const withKind = (cells: readonly Cell[], kind: ExtraKind): Cell[] => Array.from({ length: Math.max(cells.length, EXTRA_COLS.kind + 1) }, (_, i) => (i === EXTRA_COLS.kind ? kind : cells[i] ?? ""));

/** The stored rows as the Log's entries (one shape with the production rows, so the Day summary and Machine output read
 *  them as they read a paper's line): the item is the part, `extra` its kind; no FG, Parts # or placement. */
export function extraEntries(rows: readonly LogSourceRow[]): LogEntry[] {
  return [...rows].sort((a, b) => a.rowNo - b.rowNo).map((r) => {
    const c = r.cells, qty = c[EXTRA_COLS.qty];
    return {
      id: r.id, day: typeof c[EXTRA_COLS.date] === "number" ? isoOf(Math.floor(c[EXTRA_COLS.date] as number)) : text(c[EXTRA_COLS.date]),
      shift: text(c[EXTRA_COLS.shift]), stage: text(c[EXTRA_COLS.stage]), machine: text(c[EXTRA_COLS.machine]), fg: "", part: text(c[EXTRA_COLS.item]), partsNo: "",
      qty: typeof qty === "number" ? qty : null, mo: text(c[EXTRA_COLS.mo]), bom: "", note: text(c[EXTRA_COLS.note]), line: extraLineOf(c) ?? "TR",
      placed: "", placedOk: false, placedMo: text(c[EXTRA_COLS.mo]), origin: r.origin === "app" ? "app" : "sheet", by: r.recordedBy,
      at: r.recordedAt?.toISOString() ?? null, source: r.fromFile ?? "", recording: r.recordingId, changed: r.changedAt !== null,
      voided: r.voidedAt ? { at: r.voidedAt.toISOString(), by: r.voidedBy, reason: r.voidReason } : null,
      extra: extraKindOf(c),
    };
  });
}

/** An extra-work row's identity: everything but its note (a paper's line read twice is the same line)
 *  and its kind, which may have been changed since (#1327); two kinds on one paper are two lines. */
export const extraLineKey = (cells: readonly Cell[]) => cells.slice(0, EXTRA_COLS.note).map((c, i) => (i === EXTRA_COLS.kind ? "" : i === EXTRA_COLS.date && typeof c === "number" ? String(Math.floor(c)) : text(c).toLowerCase())).join("|");

/** The very line stands among the recorded ones. */
export const EXTRA_AGAIN = "already recorded";
/** Why an extra-work row is not simply recorded (Beda 14-12: never the same work twice): the same line already recorded
 *  (live rows only), or twice in this review. Null: clean; else recorded only when "record anyway" is ticked on it. */
export function extraFlags(held: readonly (readonly Cell[])[], rows: readonly (readonly Cell[])[]): (string[] | null)[] {
  const was = new Set(held.map(extraLineKey)), seen = new Set<string>();
  return rows.map((c) => {
    const k = extraLineKey(c), own = `${k}|${extraKindOf(c).toLowerCase()}`, why: string[] = [];
    if (was.has(k)) why.push(EXTRA_AGAIN);
    if (seen.has(own)) why.push("twice in this review");
    seen.add(own);
    return why.length ? why : null;
  });
}
