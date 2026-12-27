import { describe, expect, it } from "vitest";
import { CARD_KINDS, CARD_PIECES, checkPieces, keptPieces, PIECE_MOST, piecesSaid, shippedPieces } from "./cardPieces";

describe("what a card holds", () => {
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
  it("is said by its pieces' titles", () => {
    expect(piecesSaid("order", [{ id: "made", most: 3 }, { id: "due" }])).toBe("Finished of each component (3), Due");
  });
});
