import { describe, expect, it } from "vitest";
import { foldWent } from "./reports/figureDays";
import { CARD_KINDS, CARD_PIECES, cardsHeld, keptPieces, PIECE_MOST, rowsOf, shippedPieces } from "./cardPieces";
import { checkPieces, PIECE_WORDS, piecesSaid } from "./cardPieceWords";

describe("what a card holds", () => {
  it("every piece has its words, and no words are left without a piece", () => {
    for (const kind of CARD_KINDS) expect(Object.keys(PIECE_WORDS[kind]).sort(), kind).toEqual(Object.keys(CARD_PIECES[kind]).sort());
  });
  it("every kind comes with a list its own check takes, the pieces added later aside", () => {
    for (const kind of CARD_KINDS) {
      expect(checkPieces(kind, shippedPieces(kind)), kind).toBeNull();
      expect(checkPieces(kind, Object.keys(CARD_PIECES[kind]).map((id) => ({ id }))), kind).toBeNull();
    }
    expect(shippedPieces("order").map((p) => p.id)).not.toContain("made");
  });
  it("says what is wrong with a list", () => {
    expect(checkPieces("order", "lead")).toMatch(/list/);
    expect(checkPieces("order", [])).toMatch(/at least one/);
    expect(checkPieces("order", [{ id: "photo" }])).toMatch(/no piece "photo".*lead, road/);
    expect(checkPieces("order", [{ id: "constructor" }])).toMatch(/no piece/);
    expect(checkPieces("order", [{ id: "due" }, { id: "due" }])).toMatch(/twice/);
    expect(checkPieces("order", [{ id: "due", most: 3 }])).toMatch(/no number/);
    for (const most of [0, PIECE_MOST + 1, 2.5, "3"]) expect(checkPieces("order", [{ id: "road", most }]), String(most)).toMatch(/1 to 10/);
    expect(checkPieces("order", [{ id: "means" }])).toMatch(/never alone/);
  });
  it("reads a kept list past a piece the app no longer has, and falls back to the card as it came", () => {
    expect(keptPieces("machine", [{ id: "made", most: 7 }, { id: "gone" }, { id: "made" }, { id: "lead", most: 4 }, 5])).toEqual([{ id: "made", most: 7 }, { id: "lead" }]);
    expect(keptPieces("machine", [{ id: "gone" }])).toEqual(shippedPieces("machine"));
    expect(keptPieces("machine", null)).toEqual(shippedPieces("machine"));
  });
  it("a report's figure draws no more days than are read for it", () => {
    expect(checkPieces("figure", [{ id: "days", most: 8 }])).toMatch(/1 to 7/);
    expect(foldWent([{ to: "a", n: 5 }, { to: "b", n: 3 }, { to: "9 more", n: 2, more: 9 }], 1)).toEqual([{ to: "a", n: 5 }, { to: "10 more", n: 5, more: 10 }]);
    expect(foldWent([{ to: "a", n: 5 }, { to: "b", n: 3 }], 1)).toHaveLength(2);
  });
  it("says for every kind of card how many rows each piece draws: a changed list's number, else its own", () => {
    const held = cardsHeld({ machine: [{ id: "made", most: 7 }, { id: "shifts" }] });
    expect(held.machine).toEqual([{ id: "made", most: 7 }, { id: "shifts" }]);
    expect(held.name).toEqual([{ id: "row", most: 5 }, { id: "opens" }]);
    expect(CARD_KINDS.every((k) => held[k].every((p) => (p.most ?? 0) === rowsOf(k, { id: p.id, most: p.most })))).toBe(true);
  });
  it("is said by its pieces' titles", () => {
    expect(piecesSaid("order", [{ id: "made", most: 3 }, { id: "due" }])).toBe("Finished of each component (3), Due");
  });
});
