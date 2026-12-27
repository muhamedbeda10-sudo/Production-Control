import "server-only";
import { CARD_NAME, checkPieces, PIECE_WORDS, piecesSaid } from "@/lib/domain/cardPieceWords";
import { CARD_KINDS, CARD_PIECES, isCardKind, mostOf, PIECE_MOST, shippedPieces, type CardKind, type CardPiece } from "@/lib/domain/cardPieces";
import { cardLists, saveCardList } from "@/lib/server/cardPieces";
import { CARDS_KEY, cardsShown, NEW_PREFIX } from "@/lib/domain/userPrefs";
import { UserError } from "@/lib/server/errors";
import { getUserPrefsByPrefix, saveUserPrefOf } from "@/lib/server/userPrefs";
import { proposeTool } from "../actions";
import { guarded, json } from "./result";
import type { ActionDef, ReadTool } from "./types";

// What the card over a thing holds, through the API (#1370): read with every piece it can hold, changed on a card.

const KEY = `${NEW_PREFIX}${CARDS_KEY}` as const;
/** Whether the cards are shown to this account (#1380). */
const shownTo = async (userId: number) => cardsShown((await getUserPrefsByPrefix(userId, KEY, 1))[0]?.value !== "false");

export const getCardPieces: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_card_pieces", title: "Reading what the cards hold", access: "views.define",
  description: "`shown` = whether this account sees the cards that open over what the mouse rests on (turned with propose_cards_shown). `cards` = what the card over each kind of thing holds (an order, a BoM, a recorded row, a machine, a line, a month's plan, a type, a department's day, a report's figure, a report's name or link): `now` = its pieces in the order it draws them, `own` = whether that was changed from how it came, `can` = every piece it can hold with its title and what it shows; `rows` = how many rows or days a piece draws when `most` is not set, `up_to` = the most it can (pieces without it take no `most`). Change one with propose_card_pieces.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guarded(async (_i, ctx) => {
    const own = await cardLists();
    return json({ shown: await shownTo(ctx.user.id), cards: CARD_KINDS.map((kind) => ({ kind, over: CARD_NAME[kind], own: !!own[kind], now: own[kind] ?? shippedPieces(kind), can: Object.entries(CARD_PIECES[kind]).map(([id, p]) => ({ id, ...PIECE_WORDS[kind][id], ...(p.rows ? { rows: p.rows, up_to: mostOf(p) } : {}) })) })) });
  }, "read what the cards hold"),
};

interface PiecesIn { kind: CardKind; reason: string; pieces?: CardPiece[]; as_it_came?: true }
const cardPiecesCard: ActionDef<PiecesIn> = {
  name: "propose_card_pieces", title: "Set what a card holds", access: "views.define", screens: [],
  description: `PROPOSE what the card over a kind of thing holds: pieces = the whole list in the order it is drawn, each an id of get_card_pieces (\`can\`), with \`most\` (1 to its \`up_to\`) for how many rows or days a piece draws where it takes one; as_it_came: true instead of pieces = the card as it came with the app. Read get_card_pieces first and send every piece that stays. A long card loses its foot on a low window, so the first pieces are the sure ones. No figure or words of your own can be put on a card. The older list stays in Change history; send it again to go back. No release: a page shows it once it is loaded again. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.`,
  schema: { type: "object", additionalProperties: false, required: ["kind", "reason"], properties: {
    kind: { type: "string", enum: [...CARD_KINDS] },
    pieces: { type: "array", maxItems: 20, items: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", maxLength: 40 }, most: { type: "integer", minimum: 1, maximum: PIECE_MOST } } } },
    as_it_came: { type: "boolean", description: "true puts the card back as it came, with no pieces." },
    reason: { type: "string", maxLength: 200, description: "Why, in a few words, for Change history." } } },
  parse(raw) {
    if (!isCardKind(raw.kind)) return `kind is one of ${CARD_KINDS.join(", ")}`;
    if (typeof raw.reason !== "string" || !raw.reason.trim()) return "reason says why in a few words";
    const { kind } = raw, reason = raw.reason.trim(), back = raw.as_it_came === true;
    if (back === (raw.pieces !== undefined)) return "send pieces (the whole list), or as_it_came: true";
    if (back) return { kind, reason, as_it_came: true };
    return checkPieces(kind, raw.pieces) ?? { kind, reason, pieces: raw.pieces as CardPiece[] };
  },
  async prepare(i) {
    const own = (await cardLists())[i.kind], came = shippedPieces(i.kind), was = own ?? came, next = i.pieces ?? came;
    if (JSON.stringify(own ?? null) === JSON.stringify(i.pieces ?? null) || (!own && JSON.stringify(came) === JSON.stringify(next))) return `The card of ${CARD_NAME[i.kind]} holds this already: nothing to change.`;
    return {
      title: `${i.pieces ? "Set what" : "Put back what"} the card of ${CARD_NAME[i.kind]} holds`, summary: `Shown once a page is loaded again. ${i.reason}`,
      // what comes and what goes, and then the whole of it in its order
      changes: [
        ...[["Added", next, was], ["Taken out", was, next]].flatMap(([label, a, b]) => {
          const only = (a as CardPiece[]).filter((p) => !(b as CardPiece[]).some((x) => x.id === p.id));
          return only.length ? [{ label: label as string, after: piecesSaid(i.kind, only) }] : [];
        }),
        { label: `The card of ${CARD_NAME[i.kind]}, in its order`, after: piecesSaid(i.kind, next) },
      ],
      risk: "low", snapshot: { was: JSON.stringify(own ?? null) },
    };
  },
  async execute(i, by, snapshot) {
    if (JSON.stringify((await cardLists())[i.kind] ?? null) !== snapshot.was) throw new UserError(`The card of ${CARD_NAME[i.kind]} changed since this was made: propose it again.`, "stale");
    await saveCardList(i.kind, i.pieces ?? null, i.reason, by.name);
    return `The card of ${CARD_NAME[i.kind]} now holds: ${piecesSaid(i.kind, i.pieces ?? shippedPieces(i.kind))}.`;
  },
};

interface ShownIn { show: boolean }
const cardsShownCard: ActionDef<ShownIn> = {
  name: "propose_cards_shown", title: "Turn the cards on or off", access: "views.define", screens: [],
  description: "PROPOSE turning the cards that open over what the mouse rests on: show: false = none opens on any page or report, show: true = they open again. This account's own; the same switch as \"Explain what I point at\" in the account's menu. A press opens the side panel either way. What a card holds is propose_card_pieces. It changes nothing by itself: it shows the person an approval card; saved only when they tap Approve.",
  schema: { type: "object", additionalProperties: false, required: ["show"], properties: { show: { type: "boolean" } } },
  parse: (raw) => (typeof raw.show === "boolean" ? { show: raw.show } : "show is true or false"),
  async prepare(i, ctx) {
    const now = await shownTo(ctx.user.id);
    if (now === i.show) return `The cards are ${now ? "on" : "off"} already: nothing to change.`;
    return { title: `Turn the cards ${i.show ? "on" : "off"}`, summary: "The cards that open over what the mouse rests on, on this account.", changes: [{ label: "Cards", before: now ? "on" : "off", after: i.show ? "on" : "off" }], risk: "low", snapshot: { was: now } };
  },
  async execute(i, by, snapshot) {
    if ((await shownTo(by.id)) !== snapshot.was) throw new UserError("The cards were turned since this was made: propose it again.", "stale");
    await saveUserPrefOf(by.id, KEY, JSON.stringify(i.show));
    return `The cards are ${i.show ? "on" : "off"} once a page is loaded again.`;
  },
};

export const CARD_PIECE_TOOLS = [getCardPieces, proposeTool(cardPiecesCard), proposeTool(cardsShownCard)] as const;
