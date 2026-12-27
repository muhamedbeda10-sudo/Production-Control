import { LOOK_KINDS, type LookKind } from "./look";

// What the card over each kind of thing holds (#1370): a list of pieces in their order, kept in the app and changed by
// asking for it, with no release. A piece names a read of the app's own (lib/server/look.ts) and carries no figure and no
// words of its own. No list kept = the one the card came with.

/** The things a look is read for, and a report table's own two: a figure, and a name or a link. */
export const CARD_KINDS = [...LOOK_KINDS, "figure", "name"] as const;
export type CardKind = LookKind | "figure" | "name";

/** How a piece is drawn: `list` = names with their figures as bars, `fact` = a word and its value on one line. */
export type PieceForm = "lead" | "road" | "holds" | "days" | "shares" | "photo" | "list" | "fact" | "means" | "opens";
export interface PieceDef { form: PieceForm; /** The rows or days it draws; `most` sets another number. */ rows?: number; /** The most that can be asked for, when not PIECE_MOST. */ upTo?: number; /** Not on the card as it came. */ extra?: true }
/** A piece on a card; `most` = the rows or days it draws at most. */
export interface CardPiece { id: string; most?: number }

const LEAD: PieceDef = { form: "lead" };
const MEANS: PieceDef = { form: "means" };
const OPENS: PieceDef = { form: "opens" };
const ORDER = {
  lead: LEAD,
  road: { form: "road", rows: 5 },
  holds: { form: "holds" },
  days: { form: "days", rows: 10 },
  made: { form: "list", rows: 5, extra: true },
  stations: { form: "list", rows: 5, extra: true },
  due: { form: "fact" },
  expected: { form: "fact" },
  paper: { form: "fact" },
} satisfies Record<string, PieceDef>;
const SHARES: PieceDef = { form: "shares" };
const LATE: PieceDef = { form: "fact" };

/** Every piece a kind of card can hold, in the order it stands in. */
export const CARD_PIECES: Readonly<Record<CardKind, Readonly<Record<string, PieceDef>>>> = {
  order: { ...ORDER, reason: { form: "fact" }, means: MEANS },
  bom: { ...ORDER, means: MEANS },
  row: {
    lead: LEAD,
    days: { form: "days", rows: 10 },
    photo: { form: "photo" },
    went: { form: "fact" },
    order: { form: "fact" },
    usual: { form: "fact" },
    recorded: { form: "fact" },
    note: { form: "fact", extra: true },
    means: MEANS,
  },
  machine: {
    lead: LEAD,
    made: { form: "list", rows: 4 },
    days: { form: "days", rows: 10 },
    orders: { form: "list", rows: 5, extra: true },
    shifts: { form: "fact" },
    stops: { form: "fact" },
    means: MEANS,
  },
  line: {
    lead: LEAD,
    days: { form: "days", rows: 10 },
    types: { form: "list", rows: 5, extra: true },
    shares: SHARES,
    finished: { form: "fact" },
    late: LATE,
    other: { form: "fact" },
    means: MEANS,
  },
  plan: {
    lead: LEAD,
    types: { form: "list", rows: 6 },
    shares: SHARES, late: LATE,
    changes: { form: "fact" },
    means: MEANS,
  },
  type: {
    lead: LEAD,
    days: { form: "days", rows: 10 },
    latest: { form: "list", rows: 5, extra: true },
    shares: SHARES, late: LATE,
    top: { form: "fact" },
    means: MEANS,
  },
  dept: {
    lead: LEAD,
    against: { form: "list", rows: 6 },
    days: { form: "days", rows: 10 },
    owed: { form: "fact" },
    means: MEANS,
  },
  figure: {
    means: MEANS,
    days: { form: "days", rows: 7, upTo: 7 },
    went: { form: "list", rows: 5 },
    parts: { form: "list", rows: 8 },
    rank: { form: "list", rows: 5 },
    opens: OPENS,
  },
  name: {
    row: { form: "list", rows: 5 },
    opens: OPENS,
  },
};

/** The rows or days a piece can be asked to draw at most, which is also what is read for it. */
export const PIECE_MOST = 10;
export const pieceOf = (kind: CardKind, id: string): PieceDef | undefined => (Object.hasOwn(CARD_PIECES[kind], id) ? CARD_PIECES[kind][id] : undefined);
/** The card as it came with the app. */
export const shippedPieces = (kind: CardKind): CardPiece[] => Object.entries(CARD_PIECES[kind]).filter(([, p]) => !p.extra).map(([id]) => ({ id }));

export const isCardKind = (kind: unknown): kind is CardKind => CARD_KINDS.some((k) => k === kind);
export const isPiece = (p: unknown): p is CardPiece => typeof p === "object" && p !== null && typeof (p as CardPiece).id === "string";
export const mostOf = (d: PieceDef) => d.upTo ?? PIECE_MOST;
/** How many rows or days a piece draws: what its list asks for, else what it came with. */
export const rowsOf = (kind: CardKind, p: CardPiece | undefined): number => p?.most ?? (p && pieceOf(kind, p.id)?.rows) ?? 0;
export const badMost = (d: PieceDef, most: unknown) => most !== undefined && (!d.rows || typeof most !== "number" || !Number.isInteger(most) || most < 1 || most > mostOf(d));

/** The small lines that make no card by themselves. */
export const SMALL: ReadonlySet<string> = new Set(["means", "opens"]);

/** A kept list as a card draws it: a piece the app no longer has is left out, a list with nothing left is the shipped one. */
export function keptPieces(kind: CardKind, kept: unknown): CardPiece[] {
  const seen = new Set<string>(), own = (Array.isArray(kept) ? kept.filter(isPiece) : []).flatMap((p) => {
    const d = pieceOf(kind, p.id);
    if (!d || seen.has(p.id)) return [];
    seen.add(p.id);
    return [p.most === undefined || badMost(d, p.most) ? { id: p.id } : { id: p.id, most: p.most }];
  });
  return own.some((p) => !SMALL.has(p.id)) ? own : shippedPieces(kind);
}

/** The lists kept, by kind; a kind that is not here is as it came. */
export type CardLists = Partial<Record<CardKind, CardPiece[]>>;
/** What every kind of card holds now, each piece with the rows it draws: worked out where the page is made, so the
 *  pages take no list of the pieces along (the cards' own code does, which comes when one opens). */
export type CardsHeld = Readonly<Record<CardKind, CardPiece[]>>;
export const cardsHeld = (own: CardLists): CardsHeld => Object.fromEntries(CARD_KINDS.map((kind) => [kind, (own[kind] ?? shippedPieces(kind)).map((p) => { const rows = rowsOf(kind, p); return rows ? { id: p.id, most: rows } : p; })])) as Record<CardKind, CardPiece[]>;
