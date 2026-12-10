import { describe, expect, it } from "vitest";
import { agreedSpec, finsGroup } from "./groupSpread";

describe("agreedSpec — one value for the whole BOM, or none", () => {
  it("gives the value back when every MO already carries it", () => {
    expect(agreedSpec(["RAL 7035", "RAL 7035", " RAL 7035 "])).toBe("RAL 7035");
  });

  it("ignores the MOs that have nothing written", () => {
    expect(agreedSpec(["RAL 7035", null, "", "   ", undefined])).toBe("RAL 7035");
  });

  it("is empty when nobody carries it — the cell is there to be filled", () => {
    expect(agreedSpec([null, "", undefined])).toBe("");
  });

  it("reports a disagreement rather than picking a side", () => {
    expect(agreedSpec(["RAL 7035", "RAL 9002"])).toBeNull();
  });
});


describe("finsGroup — typing the whole BOM's Fins on the merged row", () => {
  const rows = [
    { mo: "MO-1", required: 10, fins: "10" },
    { mo: "MO-2", required: 6, fins: "2" },
    { mo: "MO-3", required: 4, fins: null },
  ];

  it("adds up what the MOs already carry", () => {
    expect(finsGroup(rows)!.current).toBe(12);
  });

  it("gives each MO room up to its own order quantity, and back what it carries", () => {
    expect(finsGroup(rows)!.members).toEqual([
      { mo: "MO-1", capAdd: 0, capSub: 10 },
      { mo: "MO-2", capAdd: 4, capSub: 2 },
      { mo: "MO-3", capAdd: 4, capSub: 0 },
    ]);
  });

  it("refuses the whole group when one MO's Fins is text", () => {
    expect(finsGroup([{ mo: "MO-1", required: 10, fins: "2 rows" }])).toBeNull();
    expect(finsGroup([{ mo: "MO-1", required: 10, fins: "-3" }])).toBeNull();
  });

  it("treats an MO with nothing written as nothing finned yet", () => {
    const g = finsGroup([{ mo: "MO-1", required: 5, fins: "  " }])!;
    expect(g.current).toBe(0);
    expect(g.members[0]).toEqual({ mo: "MO-1", capAdd: 5, capSub: 0 });
  });
});
