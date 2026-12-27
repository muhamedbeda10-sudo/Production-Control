import { LOOK_KINDS, type LookKind } from "./look";

// What the card over each kind of thing holds (#1370): a list of pieces in their order, kept in the app and changed by
// asking for it, with no release. A piece names a read of the app's own (lib/server/look.ts) and carries no figure and no
// words of its own. No list kept = the one the card came with.

export type CardKind = LookKind;
export const CARD_KINDS = LOOK_KINDS;
export const CARD_NAME: Readonly<Record<CardKind, string>> = {
  order: "an order", bom: "a BoM", row: "a recorded row", machine: "a machine", line: "a line", plan: "a month's plan", type: "a type of a line", dept: "a department's day",
};

/** How a piece is drawn: `list` = names with their figures as bars, `fact` = a word and its value on one line. */
export type PieceForm = "lead" | "road" | "holds" | "days" | "shares" | "photo" | "list" | "fact" | "means";
interface PieceDef { title: string; shows: string; form: PieceForm; /** The rows or days it draws; `most` sets another number. */ rows?: number; /** Not on the card as it came. */ extra?: true }
/** A piece on a card; `most` = the rows or days it draws at most. */
export interface CardPiece { id: string; most?: number }

const lead = (shows: string): PieceDef => ({ title: "How it stands", shows, form: "lead" });
const MEANS: PieceDef = { title: "What the figure means", shows: "What the figure under the hand counts, in a line", form: "means" };
const ORDER = {
  lead: lead("Units finished of those ordered as a ring, with how late it is"),
  road: { title: "Its way through the stations", shows: "Units of each component through each station, the one that holds it first", form: "road", rows: 5 },
  holds: { title: "What holds it", shows: "The component that holds it and what it waits for", form: "holds" },
  days: { title: "Its last days", shows: "Pieces recorded on it a day", form: "days", rows: 10 },
  made: { title: "Finished of each component", shows: "Units finished of each of its components, of those it needs", form: "list", rows: 5, extra: true },
  stations: { title: "Where it was worked", shows: "Pieces recorded on it at each station or machine, the most first", form: "list", rows: 5, extra: true },
  due: { title: "Due", shows: "The day it is due", form: "fact" },
  expected: { title: "Expected finish", shows: "The day it finishes at the floor's pace", form: "fact" },
  paper: { title: "Last paper", shows: "The last day written on it, with its pieces and station", form: "fact" },
} satisfies Record<string, PieceDef>;
const SHARES: PieceDef = { title: "Where what is left stands", shows: "Units left by the station they wait at", form: "shares" };
const LATE: PieceDef = { title: "Late orders", shows: "How many of its orders are late", form: "fact" };

/** Every piece a kind of card can hold, in the order it stands in. */
export const CARD_PIECES: Readonly<Record<CardKind, Readonly<Record<string, PieceDef>>>> = {
  order: { ...ORDER, reason: { title: "Why late", shows: "The reason written for its delay", form: "fact" }, means: MEANS },
  bom: { ...ORDER, means: MEANS },
  row: {
    lead: lead("Its pieces, its machine and its share of that machine's day"),
    days: { title: "The machine's last days", shows: "Pieces a day of its machine, this row's part marked", form: "days", rows: 10 },
    photo: { title: "Its photo", shows: "The row on the paper it was written on", form: "photo" },
    went: { title: "Where it went", shows: "The order its pieces were counted on", form: "fact" },
    order: { title: "That order", shows: "What is left of the order it went on", form: "fact" },
    usual: { title: "Its usual day", shows: "The pieces its machine makes on a usual day", form: "fact" },
    recorded: { title: "Recorded", shows: "Who recorded it and when", form: "fact" },
    note: { title: "Its note", shows: "The note written on the row", form: "fact", extra: true },
    means: MEANS,
  },
  machine: {
    lead: lead("Its pieces that day beside its usual day"),
    made: { title: "What it made", shows: "Its pieces that day by component", form: "list", rows: 4 },
    days: { title: "Its last days", shows: "Pieces a day, both shifts, with its usual day", form: "days", rows: 10 },
    orders: { title: "The orders it worked on", shows: "Its pieces that day by order", form: "list", rows: 5, extra: true },
    shifts: { title: "Day and night", shows: "Its pieces of each shift", form: "fact" },
    stops: { title: "Stopped", shows: "The hours it stood in the last 7 days", form: "fact" },
    means: MEANS,
  },
  line: {
    lead: lead("Units made of the month's plan as a ring, with what it needs a day"),
    days: { title: "Its last days", shows: "Units finished a day beside the target", form: "days", rows: 10 },
    types: { title: "Left of each type", shows: "Units still to finish of each type on the plan", form: "list", rows: 5, extra: true },
    shares: SHARES,
    finished: { title: "Finished that day", shows: "Units finished on the last day beside its target", form: "fact" },
    late: { ...LATE, title: "Late orders of the plan" },
    other: { title: "Late from other plans", shows: "Late orders of the line that are on other plans", form: "fact" },
    means: MEANS,
  },
  plan: {
    lead: lead("Units made of the plan as a ring"),
    types: { title: "Left of each type", shows: "Units still to finish of each type, of what its open orders ask", form: "list", rows: 6 },
    shares: SHARES, late: LATE,
    changes: { title: "Changed, cancelled", shows: "How many of its orders were changed or cancelled", form: "fact" },
    means: MEANS,
  },
  type: {
    lead: lead("Units made of its open orders as a ring"),
    days: { title: "Its last days", shows: "Units finished a day", form: "days", rows: 10 },
    latest: { title: "Its late orders", shows: "Its late orders by their days late, the latest first", form: "list", rows: 5, extra: true },
    shares: SHARES, late: LATE,
    top: { title: "The latest", shows: "The order that is the most days late", form: "fact" },
    means: MEANS,
  },
  dept: {
    lead: lead("Its share of the day's target"),
    against: { title: "Against the target", shows: "Whole units of each component beside its target, or its pieces", form: "list", rows: 6 },
    days: { title: "Its last days", shows: "Its share of the target a day", form: "days", rows: 10 },
    owed: { title: "No paper yet", shows: "The department whose paper has not come", form: "fact" },
    means: MEANS,
  },
};

/** The rows or days a piece can be asked to draw at most, which is also what is read for it. */
export const PIECE_MOST = 10;
export const pieceOf = (kind: CardKind, id: string): PieceDef | undefined => (Object.hasOwn(CARD_PIECES[kind], id) ? CARD_PIECES[kind][id] : undefined);
/** The card as it came with the app. */
export const shippedPieces = (kind: CardKind): CardPiece[] => Object.entries(CARD_PIECES[kind]).filter(([, p]) => !p.extra).map(([id]) => ({ id }));

export const isCardKind = (kind: unknown): kind is CardKind => CARD_KINDS.some((k) => k === kind);
const isPiece = (p: unknown): p is CardPiece => typeof p === "object" && p !== null && typeof (p as CardPiece).id === "string";
const badMost = (d: PieceDef, most: unknown) => most !== undefined && (!d.rows || typeof most !== "number" || !Number.isInteger(most) || most < 1 || most > PIECE_MOST);

/** What is wrong with a list for a kind of card, in words; null when nothing is. */
export function checkPieces(kind: CardKind, pieces: unknown): string | null {
  if (!Array.isArray(pieces) || !pieces.every(isPiece)) return "The pieces are a list, each with its id.";
  if (!pieces.length) return "A card holds at least one piece.";
  const seen = new Set<string>();
  for (const p of pieces) {
    const d = pieceOf(kind, p.id);
    if (!d) return `The card of ${CARD_NAME[kind]} has no piece "${p.id.slice(0, 40)}". It can hold: ${Object.keys(CARD_PIECES[kind]).join(", ")}.`;
    if (seen.has(p.id)) return `"${d.title}" is on the list twice.`;
    seen.add(p.id);
    if (badMost(d, p.most)) return d.rows ? `"${d.title}" draws 1 to ${PIECE_MOST} rows.` : `"${d.title}" has no number of rows to set.`;
  }
  return pieces.every((p) => p.id === "means") ? "What the figure means stands under something else, never alone." : null;
}

/** A kept list as a card draws it: a piece the app no longer has is left out, a list with nothing left is the shipped one. */
export function keptPieces(kind: CardKind, kept: unknown): CardPiece[] {
  const seen = new Set<string>(), own = (Array.isArray(kept) ? kept.filter(isPiece) : []).flatMap((p) => {
    const d = pieceOf(kind, p.id);
    if (!d || seen.has(p.id)) return [];
    seen.add(p.id);
    return [p.most === undefined || badMost(d, p.most) ? { id: p.id } : { id: p.id, most: p.most }];
  });
  return own.some((p) => p.id !== "means") ? own : shippedPieces(kind);
}

/** The lists kept, by kind; a kind that is not here is as it came. */
export type CardLists = Partial<Record<CardKind, CardPiece[]>>;
/** A list in words, for the card that asks for the press and for the Change history. */
export const piecesSaid = (kind: CardKind, pieces: readonly CardPiece[]): string => pieces.map((p) => `${pieceOf(kind, p.id)?.title ?? p.id}${p.most ? ` (${p.most})` : ""}`).join(", ");
