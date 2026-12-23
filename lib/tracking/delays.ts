// The delays as a record of their own (Beda 16-12, #1006): every delay note ever typed (the MO Follow-up rows, tab
// `mof`, never changed, never deleted: lib/tracking/delayNotes.ts) as one row each, with its MO as it stands now (the
// engine's status on the newest recorded day, the due day, the day the MO finished), the note's revision of the MO and
// how late it ran against its due day and against what the note expected. A delayed MO with no note yet is a row too,
// so nothing late is missed. No rule of its own: the status, the due day and the expected day are the engine's.
import type { OrderFigures } from "./engine";
import { MOF_COLS } from "./engine/inputs/tables";
import { cellNumber, cellText } from "./cells";
import { noteText } from "./delayNotes";
import { isoOf, serialOf } from "@/lib/domain/dates";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";

/** Where the delay stands now: the MO still Delayed (Open), back on time but not finished (Recovered), finished (Closed),
 *  or no longer on the plans. */
export const DELAY_STATES = ["Open", "Recovered", "Closed", "Not on the plans"] as const;
export type DelayState = (typeof DELAY_STATES)[number];

export interface DelayRow {
  /** The row's own number (a table key): the note's row id, negative on a delayed MO's row with no note yet. */
  id: number;
  /** The note's row id (its Change history); null when no note yet. */
  noteId: number | null;
  moKey: string; mo: string; soi: string; so: string; fg: string; product: string;
  line: ProductLine | null; planLine: string;
  /** The day it was noted (the report day the note was typed on); null when no note yet. */
  noted: string | null;
  by: string | null; at: string | null;
  reason: string; action: string;
  /** The completion day the note expected (typed), else null. */
  expected: string | null;
  /** What stands once this note is in: its own words, or the older note's where it left the cell blank ("-" clears it), as the engine reads them. */
  reasonNow: string; planNow: string;
  /** The completion day that stands once this note is in, typed on it or on an older one; null = none. */
  dayNow: string | null;
  /** Its revision of the MO: 1 = the first note, then 2, 3…; 0 = no note yet. `latest` = the MO's newest. */
  revision: number; latest: boolean;
  /** The expected day of the MO's note before it (a revision moved it). */
  before: string | null;
  /** The MO now. */
  status: string; state: DelayState;
  due: string | null;
  /** The engine's expected completion now (typed on the newest note, else computed), for an open delay. */
  expectedNow: string | null;
  /** The first recorded day the MO was Completed. */
  finished: string | null;
  /** Days from the due day / the note's expected day to the finish (while not finished: to the day the rows are read on); negative = early. */
  lateDue: number | null; lateExpected: number | null;
}

const dayOf = (v: unknown): string | null => { const n = cellNumber(v); return n === null ? null : isoOf(n); };
const moOf = (v: unknown): string => { const t = cellText(v); return t === "-" ? "" : t; };
const stands = (cell: unknown, before: string | undefined): string => (cellText(cell) ? noteText(cell) : before ?? "");
const between = (a: string | null, b: string | null): number | null => {
  const x = a ? serialOf(a) : null, y = b ? serialOf(b) : null;
  return x === null || y === null ? null : y - x;
};

/** A note as kept: its row id, its cells, who typed it and when. */
export interface NoteIn { id: number; cells: readonly unknown[]; by: string | null; at: Date | null }

/** Every note, newest first, then the delayed MOs with no note; `finished` = the MO's first Completed day by its
 *  "MO | SOI" key; `today` = ISO, the end of a delay not finished yet. */
export function delaysOf(notes: readonly NoteIn[], orders: readonly OrderFigures[], finished: ReadonlyMap<string, string>, today: string): DelayRow[] {
  const byKey = new Map(orders.filter((o) => o.moKey).map((o) => [o.moKey, o]));
  const rows: DelayRow[] = [];
  const order = [...notes].sort((a, z) => (cellNumber(a.cells[MOF_COLS.date]) ?? 0) - (cellNumber(z.cells[MOF_COLS.date]) ?? 0) || a.id - z.id);
  const seen = new Map<string, DelayRow[]>();
  for (const n of order) {
    const moKey = cellText(n.cells[MOF_COLS.moKey]);
    if (!moKey) continue;
    const o = byKey.get(moKey), mine = seen.get(moKey) ?? [];
    const expected = dayOf(n.cells[MOF_COLS.expectedDelivery]);
    rows.push({ ...head(moKey, o, finished), id: n.id, noteId: n.id, noted: dayOf(n.cells[MOF_COLS.date]), by: n.by, at: n.at ? n.at.toISOString() : null,
      reason: noteText(n.cells[MOF_COLS.delayReason]), action: noteText(n.cells[MOF_COLS.action]), expected,
      reasonNow: stands(n.cells[MOF_COLS.delayReason], mine.at(-1)?.reasonNow), planNow: stands(n.cells[MOF_COLS.action], mine.at(-1)?.planNow),
      dayNow: cellText(n.cells[MOF_COLS.expectedDelivery]) ? expected : mine.at(-1)?.dayNow ?? null,
      revision: mine.length + 1, latest: false, before: mine.at(-1)?.expected ?? null, lateDue: null, lateExpected: null });
    seen.set(moKey, [...mine, rows.at(-1)!]);
  }
  for (const list of seen.values()) list.at(-1)!.latest = true;
  // a delayed MO nobody wrote a note for yet
  for (const o of orders) if (o.moKey && o.status === "Delayed" && !seen.has(o.moKey))
    rows.push({ ...head(o.moKey, o, finished), id: -(rows.length + 1), noteId: null, noted: null, by: null, at: null, reason: "", action: "", reasonNow: "", planNow: "", dayNow: null, expected: null, revision: 0, latest: true, before: null, lateDue: null, lateExpected: null });
  for (const r of rows) {
    const end = r.finished ?? today;
    r.lateDue = between(r.due, end);
    r.lateExpected = between(r.expected, end);
  }
  return rows.reverse();
}

function head(moKey: string, o: OrderFigures | undefined, finished: ReadonlyMap<string, string>) {
  const [mo = "", soi = ""] = moKey.split(" | ");
  const status = o ? cellText(o.status) : "";
  const done = finished.get(moKey) ?? null;
  const state: DelayState = !o ? (done ? "Closed" : "Not on the plans") : status === "Completed" ? "Closed" : status === "Delayed" ? "Open" : "Recovered";
  return {
    moKey, mo: o ? moOf(o.mo) || mo : mo, soi: o ? cellText(o.soi) || soi : soi === "-" ? "" : soi, so: o ? cellText(o.project) : "", fg: o ? cellText(o.fgCode) : "",
    product: o ? cellText(o.product) : "", line: o ? screenLineOf(o.lineLabel) : null, planLine: o ? cellText(o.lineLabel) : "",
    status: status || (done ? "Completed" : ""), state, due: o ? dayOf(o.dueDate) : null,
    expectedNow: o && status === "Delayed" ? dayOf(o.expectedDelivery) : null,
    finished: state === "Closed" ? done ?? null : null,
  };
}

/** The rows of one MO (Trace), oldest first. */
export const delaysOfMo = (rows: readonly DelayRow[], mo: string): DelayRow[] =>
  rows.filter((r) => r.mo.toUpperCase() === mo.trim().toUpperCase()).reverse();

/** A note that says the MO is done ("Done, today delivery"): with units still open, the note or the papers are wrong (#1256). */
export const noteSaysDone = (n: Pick<DelayRow, "reason" | "action">): boolean => {
  const words = `${n.reason} ${n.action}`;
  return /\b(done|finished|completed?)\b/i.test(words) && !/\b(not|no|will|to be|until|till|when|once|before|if|after|unless)\b/i.test(words);
};

/** Each MO's newest note up to `day`, by its number (upper case): what the Orders page says of a late order (#1271). A
 *  delayed MO with no note yet is there with none. */
export function latestNotes(rows: readonly DelayRow[], day: string): Record<string, DelayRow> {
  const out: Record<string, DelayRow> = {};
  for (const r of rows) {
    if (!r.mo || (r.noted && r.noted > day)) continue;
    const k = r.mo.toUpperCase(), had = out[k];
    if (!had || (r.noted ?? "") > (had.noted ?? "") || (r.noted === had.noted && r.revision > had.revision)) out[k] = r;
  }
  return out;
}

/** The MO a note is typed for (components/flow/DelayNotePanel.tsx): the form opens on what stands now, so saving it never
 *  clears what an older note said. */
export interface NoteRow { moKey: string; mo: string; product: string; fg: string; reason: string; action: string; expected: string | null; expectedTyped: boolean }
export const noteRowOf = (r: DelayRow): NoteRow => ({ moKey: r.moKey, mo: r.mo, product: r.product, fg: r.fg, reason: r.reasonNow, action: r.planNow, expected: r.dayNow ?? r.expectedNow, expectedTyped: !!r.dayNow });

/** One order of the delay record: where it stands now (its newest row) and every note it has, the newest first. */
export interface NotedOrder { now: DelayRow; notes: DelayRow[] }

/** The delay record an order a row, the latest first; the words searched for are looked for in all of its notes. */
export function notedOrders(rows: readonly DelayRow[], find = ""): NotedOrder[] {
  const by = new Map<string, DelayRow[]>();
  for (const r of rows) by.set(r.moKey, [...(by.get(r.moKey) ?? []), r]);
  const q = find.trim().toLowerCase();
  return [...by.values()].filter((l) => !q || l.some((r) => [r.mo, r.soi, r.so, r.fg, r.product, r.reason, r.action].some((x) => x.toLowerCase().includes(q))))
    .map((l) => ({ now: l.find((r) => r.latest) ?? l[0], notes: l.filter((r) => r.noteId !== null).sort((a, b) => b.revision - a.revision) }))
    .sort((a, b) => (b.now.lateDue ?? -Infinity) - (a.now.lateDue ?? -Infinity) || a.now.moKey.localeCompare(b.now.moKey));
}
