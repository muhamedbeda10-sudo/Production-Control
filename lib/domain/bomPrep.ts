// A BOM's drawing and nesting: whether engineering has its drawing ready, or
// its drawing AND its nesting (the sheets laid out for the laser / the punch).
// One mark per BOM of a line — every MO of the BOM shares it — and the marks
// run in order: nothing → drawing ready → drawing & nesting ready. Nesting
// is never marked without the drawing; a step back is a mark like any other.
//
// Every mark is kept (BomPrepEvent): the BOM's state is its latest, and its
// history — the day each was ready, who marked it and when — opens from the
// mark on the Plan Tracker. The marks are typed on the Plan Tracker (both
// lines) and read on the first stage's Floor page (Fabrication; the panels'
// Punching), where the nesting is what the cutting waits on.

export const BOM_PREP_STATES = ["none", "drawing", "nesting"] as const;
export type BomPrepState = (typeof BOM_PREP_STATES)[number];

export function isBomPrepState(x: unknown): x is BomPrepState {
  return typeof x === "string" && (BOM_PREP_STATES as readonly string[]).includes(x);
}

/** What each state says, in full. */
export const BOM_PREP_WORDS: Record<BomPrepState, string> = {
  none: "Not ready",
  drawing: "Drawing ready",
  nesting: "Drawing & nesting ready",
};

/** The short tag beside a BOM. */
export const BOM_PREP_TAG: Record<BomPrepState, string> = {
  none: "—",
  drawing: "DWG",
  nesting: "DWG+NEST",
};

/** A BOM's mark as the screens read it: its latest state. */
export interface BomPrepMark {
  state: BomPrepState;
  /** The day it was ready, as given (YYYY-MM-DD). */
  dateISO: string;
  by: string | null;
  /** When the mark was made. */
  atISO: string;
  note: string | null;
}

/** One mark of a BOM's history, the newest first. */
export interface BomPrepEventView extends BomPrepMark {
  id: number;
}

/** The longest BOM and note kept. */
export const BOM_MAX = 64;
export const NOTE_MAX = 300;

/** A BOM as the marks key it: trimmed, upper-cased — the orders' own spelling up to case. */
export function bomPrepKey(bom: string): string {
  return bom.trim().toUpperCase();
}

/** The marks' filter on a sheet: every BOM, or the ones at one state. */
export const BOM_PREP_FILTERS = ["", "none", "drawing", "nesting", "notNesting"] as const;
export type BomPrepFilter = (typeof BOM_PREP_FILTERS)[number];

export function isBomPrepFilter(x: unknown): x is BomPrepFilter {
  return typeof x === "string" && (BOM_PREP_FILTERS as readonly string[]).includes(x);
}

/** The state of a BOM on a sheet — no mark reads "none". */
export function prepStateOf(marks: Readonly<Record<string, BomPrepMark>>, bom: string): BomPrepState {
  return marks[bomPrepKey(bom)]?.state ?? "none";
}

/** Whether a BOM passes the sheet's drawing filter. */
export function matchesPrepFilter(state: BomPrepState, filter: BomPrepFilter): boolean {
  if (filter === "") return true;
  if (filter === "notNesting") return state !== "nesting";
  return state === filter;
}

/** The filter's choices, with how many orders each would show. */
export function prepFilterOptions(counts: Record<BomPrepState, number>): { value: string; label: string }[] {
  return [
    { value: "none", label: `Not ready (${counts.none})` },
    { value: "drawing", label: `Drawing only (${counts.drawing})` },
    { value: "nesting", label: `Drawing & nesting (${counts.nesting})` },
    { value: "notNesting", label: `Nesting not ready (${counts.none + counts.drawing})` },
  ];
}

export interface BomPrepInput {
  state: BomPrepState;
  dateISO: string;
  note: string | null;
}

/** Why a mark cannot be made, or null when it can. The day it was ready is a
 *  real day, not after today; the same state on the same day as the current
 *  mark changes nothing. */
export function bomPrepRefusal(input: { state: unknown; dateISO: unknown; note?: unknown }, current: BomPrepMark | null, todayISO: string): string | null {
  if (!isBomPrepState(input.state)) return "Pick what is ready.";
  if (typeof input.dateISO !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input.dateISO) || Number.isNaN(Date.parse(`${input.dateISO}T00:00:00Z`)) || new Date(`${input.dateISO}T00:00:00Z`).toISOString().slice(0, 10) !== input.dateISO) {
    return "Pick the day it was ready.";
  }
  if (input.dateISO > todayISO) return "The day it was ready cannot be after today.";
  if (input.dateISO < "2020-01-01") return "Pick the day it was ready.";
  if (input.note !== undefined && input.note !== null && (typeof input.note !== "string" || input.note.length > NOTE_MAX)) return `Keep the note under ${NOTE_MAX} characters.`;
  const curState = current?.state ?? "none";
  if (input.state === curState && (input.state === "none" || current?.dateISO === input.dateISO)) return `It is already marked “${BOM_PREP_WORDS[curState]}”.`;
  return null;
}

/** "Drawing ready → Drawing & nesting ready", what a mark changed. */
export function prepStepWords(from: BomPrepState, to: BomPrepState): string {
  return from === to ? `${BOM_PREP_WORDS[to]} (day corrected)` : `${BOM_PREP_WORDS[from]} → ${BOM_PREP_WORDS[to]}`;
}
