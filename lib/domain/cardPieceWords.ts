import { badMost, CARD_PIECES, isPiece, mostOf, pieceOf, SMALL, type CardKind, type CardPiece } from "./cardPieces";

// The pieces of the cards in words (#1370), for who chooses among them: the assistant, the API and the Change history.
// Apart from the pieces themselves, which every page carries. A test holds that each piece has its words.

export const CARD_NAME: Readonly<Record<CardKind, string>> = {
  order: "an order", bom: "a BoM", row: "a recorded row", machine: "a machine", line: "a line", plan: "a month's plan", type: "a type of a line", dept: "a department's day", figure: "a report's figure", name: "a report's name or link",
};

export interface PieceWords { title: string; shows: string }
const lead = (shows: string): PieceWords => ({ title: "How it stands", shows });
const MEANS: PieceWords = { title: "What the figure means", shows: "What the figure under the hand counts, in a line" };
const OPENS: PieceWords = { title: "What a press opens", shows: "Where a press on it leads, always last" };
const ORDER = {
  lead: lead("Units finished of those ordered as a ring, with how late it is"),
  road: { title: "Its way through the stations", shows: "Units of each component through each station, the one that holds it first" },
  holds: { title: "What holds it", shows: "The component that holds it and what it waits for" },
  days: { title: "Its last days", shows: "Pieces recorded on it a day" },
  made: { title: "Finished of each component", shows: "Units finished of each of its components, of those it needs" },
  stations: { title: "Where it was worked", shows: "Pieces recorded on it at each station or machine, the most first" },
  due: { title: "Due", shows: "The day it is due" },
  expected: { title: "Expected finish", shows: "The day it finishes at the floor's pace" },
  paper: { title: "Last paper", shows: "The last day written on it, with its pieces and station" },
} satisfies Record<string, PieceWords>;
const SHARES: PieceWords = { title: "Where what is left stands", shows: "Units left by the station they wait at" };
const LATE: PieceWords = { title: "Late orders", shows: "How many of its orders are late" };

export const PIECE_WORDS: Readonly<Record<CardKind, Readonly<Record<string, PieceWords>>>> = {
  order: { ...ORDER, reason: { title: "Why late", shows: "The reason written for its delay" }, means: MEANS },
  bom: { ...ORDER, means: MEANS },
  row: {
    lead: lead("Its pieces, its machine and its share of that machine's day"),
    days: { title: "The machine's last days", shows: "Pieces a day of its machine, this row's part marked" },
    photo: { title: "Its photo", shows: "The row on the paper it was written on" },
    went: { title: "Where it went", shows: "The order its pieces were counted on" },
    order: { title: "That order", shows: "What is left of the order it went on" },
    usual: { title: "Its usual day", shows: "The pieces its machine makes on a usual day" },
    recorded: { title: "Recorded", shows: "Who recorded it and when" },
    note: { title: "Its note", shows: "The note written on the row" },
    means: MEANS,
  },
  machine: {
    lead: lead("Its pieces that day beside its usual day"),
    made: { title: "What it made", shows: "Its pieces that day by component" },
    days: { title: "Its last days", shows: "Pieces a day, both shifts, with its usual day" },
    orders: { title: "The orders it worked on", shows: "Its pieces that day by order" },
    shifts: { title: "Day and night", shows: "Its pieces of each shift" },
    stops: { title: "Stopped", shows: "The hours it stood in the last 7 days" },
    means: MEANS,
  },
  line: {
    lead: lead("Units made of the month's plan as a ring, with what it needs a day"),
    days: { title: "Its last days", shows: "Units finished a day beside the target" },
    types: { title: "Left of each type", shows: "Units still to finish of each type on the plan" },
    shares: SHARES,
    finished: { title: "Finished that day", shows: "Units finished on the last day beside its target" },
    late: { ...LATE, title: "Late orders of the plan" },
    other: { title: "Late from other plans", shows: "Late orders of the line that are on other plans" },
    means: MEANS,
  },
  plan: {
    lead: lead("Units made of the plan as a ring"),
    types: { title: "Left of each type", shows: "Units still to finish of each type, of what its open orders ask" },
    shares: SHARES, late: LATE,
    changes: { title: "Changed, cancelled", shows: "How many of its orders were changed or cancelled" },
    means: MEANS,
  },
  type: {
    lead: lead("Units made of its open orders as a ring"),
    days: { title: "Its last days", shows: "Units finished a day" },
    latest: { title: "Its late orders", shows: "Its late orders by their days late, the latest first" },
    shares: SHARES, late: LATE,
    top: { title: "The latest", shows: "The order that is the most days late" },
    means: MEANS,
  },
  dept: {
    lead: lead("Its share of the day's target"),
    against: { title: "Against the target", shows: "Whole units of each component beside its target, or its pieces" },
    days: { title: "Its last days", shows: "Its share of the target a day" },
    owed: { title: "No paper yet", shows: "The department whose paper has not come" },
    means: MEANS,
  },
  figure: {
    means: { ...MEANS, shows: "What the figure counts, always right under it" },
    days: { title: "Its last days", shows: "A department's figure on each of the last recorded days, beside its target" },
    went: { title: "The orders it went on", shows: "The orders its units were counted on, the rest as one line" },
    parts: { title: "Its pieces by part", shows: "The loose pieces that make no whole unit yet, by part, the rest as one line" },
    rank: { title: "Beside the others", shows: "Where it stands among the column's other figures, the largest first" },
    opens: OPENS,
  },
  name: {
    row: { title: "Its row", shows: "The other figures and words of its row" },
    opens: OPENS,
  },
};

const titleOf = (kind: CardKind, id: string) => PIECE_WORDS[kind][id]?.title ?? id;

/** What is wrong with a list for a kind of card, in words; null when nothing is. */
export function checkPieces(kind: CardKind, pieces: unknown): string | null {
  if (!Array.isArray(pieces) || !pieces.every(isPiece)) return "The pieces are a list, each with its id.";
  if (!pieces.length) return "A card holds at least one piece.";
  const seen = new Set<string>();
  for (const p of pieces) {
    const d = pieceOf(kind, p.id);
    if (!d) return `The card of ${CARD_NAME[kind]} has no piece "${p.id.slice(0, 40)}". It can hold: ${Object.keys(CARD_PIECES[kind]).join(", ")}.`;
    if (seen.has(p.id)) return `"${titleOf(kind, p.id)}" is on the list twice.`;
    seen.add(p.id);
    if (badMost(d, p.most)) return d.rows ? `"${titleOf(kind, p.id)}" draws 1 to ${mostOf(d)} rows.` : `"${titleOf(kind, p.id)}" has no number of rows to set.`;
  }
  return pieces.every((p) => SMALL.has(p.id)) ? "What a figure means and what a press opens stand beside something else, never alone." : null;
}

/** A list in words, for the card that asks for the press and for the Change history. */
export const piecesSaid = (kind: CardKind, pieces: readonly CardPiece[]): string => pieces.map((p) => `${titleOf(kind, p.id)}${p.most ? ` (${p.most})` : ""}`).join(", ");
