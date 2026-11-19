import { describe, expect, it } from "vitest";
import { HELD_ROOM, agreedSpec, aheadWithRoom, aheadWords, capsFor, outOfOrderError, outOfOrderNote, outOfOrderWords, finsGroup, isFullyDelivered, spreadOverGroup, spreadWeekFirst, spreadWeeksFirst, spreadWords, type ChainState, type GroupMember } from "./groupSpread";

const m = (mo: string, capAdd: number, capSub = 0): GroupMember => ({ mo, capAdd, capSub });

describe("spreadOverGroup — one order closed before the next is touched", () => {
  it("fills the FIRST MO to its cap, then the second, then the third", () => {
    const g = [m("MO-1", 10), m("MO-2", 10), m("MO-3", 10)];
    expect(spreadOverGroup(g, 25).alloc).toEqual([
      { mo: "MO-1", qty: 10 },
      { mo: "MO-2", qty: 10 },
      { mo: "MO-3", qty: 5 },
    ]);
  });

  it("never spreads evenly — a quantity one MO can hold goes to that MO alone", () => {
    const g = [m("MO-1", 10), m("MO-2", 10), m("MO-3", 10)];
    expect(spreadOverGroup(g, 7).alloc).toEqual([{ mo: "MO-1", qty: 7 }]);
  });

  it("steps over an MO with no room and gives the pieces to the next", () => {
    // MO-1 cannot take any (nothing cut for it yet) — MO-2 takes the lot
    const g = [m("MO-1", 0), m("MO-2", 10)];
    expect(spreadOverGroup(g, 6).alloc).toEqual([{ mo: "MO-2", qty: 6 }]);
  });

  it("fills an unbounded MO without leaking into the rest", () => {
    const g = [m("MO-1", Number.POSITIVE_INFINITY), m("MO-2", 10)];
    expect(spreadOverGroup(g, 40).alloc).toEqual([{ mo: "MO-1", qty: 40 }]);
  });

  it("reports what did not fit instead of clamping", () => {
    const g = [m("MO-1", 4), m("MO-2", 3)];
    const s = spreadOverGroup(g, 12);
    expect(s.alloc).toEqual([{ mo: "MO-1", qty: 4 }, { mo: "MO-2", qty: 3 }]);
    expect(s.fits).toBe(7);
    expect(s.left).toBe(5);
  });

  it("takes a correction off the LAST MOs first", () => {
    // undoing 8 unwinds the newest filling, it does not reopen MO-1
    const g = [m("MO-1", 0, 10), m("MO-2", 0, 5), m("MO-3", 0, 5)];
    expect(spreadOverGroup(g, -8).alloc).toEqual([
      { mo: "MO-3", qty: -5 },
      { mo: "MO-2", qty: -3 },
    ]);
  });

  it("will not take back more than the stage after it allows", () => {
    const g = [m("MO-1", 0, 2), m("MO-2", 0, 1)];
    const s = spreadOverGroup(g, -9);
    expect(s.fits).toBe(3);
    expect(s.left).toBe(6);
  });

  it("does nothing for a delta of nothing, and for an empty group", () => {
    expect(spreadOverGroup([m("MO-1", 10)], 0)).toEqual({ alloc: [], left: 0, fits: 0 });
    expect(spreadOverGroup([], 5)).toMatchObject({ alloc: [], left: 5, fits: 0 });
  });

  it("treats a negative cap as no room rather than as room to borrow", () => {
    expect(spreadOverGroup([m("MO-1", -3), m("MO-2", 4)], 4).alloc).toEqual([{ mo: "MO-2", qty: 4 }]);
  });
});

describe("HELD_ROOM — an order on hold takes no part in a spread", () => {
  const group: GroupMember[] = [{ mo: "M1", ...HELD_ROOM }, { mo: "M2", capAdd: 4, capSub: 2 }, { mo: "M3", ...HELD_ROOM }];

  it("passes over it when filling, and never jumps it as an MO ahead with room", () => {
    expect(spreadOverGroup(group, 3)).toEqual({ alloc: [{ mo: "M2", qty: 3 }], left: 0, fits: 3 });
    expect(spreadOverGroup(group, 6)).toMatchObject({ left: 2, fits: 4 });
    expect(aheadWithRoom(group, "M2")).toEqual([]);
  });

  it("takes a correction off the others only", () => {
    expect(spreadOverGroup(group, -2)).toEqual({ alloc: [{ mo: "M2", qty: -2 }], left: 0, fits: 2 });
    expect(spreadOverGroup(group, -3)).toMatchObject({ left: 1, fits: 2 });
  });
});

describe("spreadWords — what the planner reads before saving", () => {
  it("names each MO by the part that differs, and the pieces it takes", () => {
    const s = spreadOverGroup([m("PF01/MO/35301-001", 29), m("PF01/MO/35302-001", 10)], 34);
    expect(spreadWords(s)).toBe("35301-001 +29 · 35302-001 +5");
  });

  it("marks a correction as a subtraction", () => {
    const s = spreadOverGroup([m("MO-A", 0, 4)], -4);
    expect(spreadWords(s)).toBe("MO-A −4");
  });
});

describe("isFullyDelivered — which orders the bulk close may touch", () => {
  const line = (delivered: number, counts = true) => ({ counts, delivered });

  it("is finished when every component it needs has reached the customer in full", () => {
    expect(isFullyDelivered(10, [line(10), line(10), line(10)])).toBe(true);
  });

  it("is NOT finished while one component is short, however far the others got", () => {
    expect(isFullyDelivered(10, [line(10), line(9), line(10)])).toBe(false);
  });

  it("ignores the components the order does not need", () => {
    // AR/MB the KVA rule excludes, or a component marked N/A
    expect(isFullyDelivered(10, [line(10), line(0, false)])).toBe(true);
  });

  it("counts a delivery beyond the order quantity as covered, not as a gap", () => {
    expect(isFullyDelivered(10, [line(12), line(10)])).toBe(true);
  });

  it("never closes an order with no quantity or no component that counts", () => {
    expect(isFullyDelivered(0, [line(0)])).toBe(false);
    expect(isFullyDelivered(10, [line(10, false)])).toBe(false);
    expect(isFullyDelivered(10, [])).toBe(false);
  });

  it("judges a component against what the plant makes of it — the outsourced share is never delivered here", () => {
    // 10 ordered, 4 of the core bought out: 6 delivered closes the core's line
    expect(isFullyDelivered(10, [{ counts: true, delivered: 6, osp: 4 }, line(10)])).toBe(true);
    expect(isFullyDelivered(10, [{ counts: true, delivered: 5, osp: 4 }, line(10)])).toBe(false);
    // a component bought out in full owes nothing and does not count
    expect(isFullyDelivered(10, [{ counts: true, delivered: 0, osp: 10 }, line(10)])).toBe(true);
    // …but an order made of nothing but bought-out parts is nobody's to close by the bulk action
    expect(isFullyDelivered(10, [{ counts: true, delivered: 0, osp: 10 }])).toBe(false);
  });
});

describe("capsFor — the chain guard as room to move", () => {
  const st = (over: Partial<ChainState> = {}): ChainState => ({
    required: 10, cut: 0, weld: 0, paint: 0, shp: 0, delivered: 0, osp: 0,
    eligible: true, paintExempt: false, ...over,
  });

  it("caps cutting at the order quantity, less what is outsourced", () => {
    expect(capsFor(st({ cut: 4, osp: 2 }), "Cut").add).toBe(4);
  });

  it("leaves cutting unbounded when the order carries no quantity", () => {
    expect(capsFor(st({ required: 0 }), "Cut").add).toBe(Number.POSITIVE_INFINITY);
  });

  it("lets each stage take only what the stage before it finished", () => {
    expect(capsFor(st({ cut: 6, weld: 2 }), "Welding").add).toBe(4);
    expect(capsFor(st({ weld: 6, shp: 1 }), "ShotBlast").add).toBe(5);
    expect(capsFor(st({ weld: 6, shp: 4, paint: 1 }), "Painting").add).toBe(3);
    expect(capsFor(st({ weld: 6, shp: 1, paintExempt: true }), "ShotBlast").add).toBe(5);
    // the core frame is never painted
    expect(capsFor(st({ weld: 6, shp: 6, paintExempt: true }), "Painting").add).toBe(0);
  });

  it("delivers only what the finishing stage produced — SHB for the core", () => {
    expect(capsFor(st({ paint: 7, delivered: 2 }), "Delivered").add).toBe(5);
    expect(capsFor(st({ shp: 7, delivered: 2, paintExempt: true }), "Delivered").add).toBe(5);
    expect(capsFor(st({ paint: 7, delivered: 2, paintExempt: true }), "Delivered").add).toBe(0);
  });

  it("gives a component the order does not need no room at all", () => {
    expect(capsFor(st({ cut: 5, eligible: false }), "Welding").add).toBe(0);
  });

  it("will not take back what the next stage has already consumed", () => {
    expect(capsFor(st({ cut: 6, weld: 6 }), "Cut").sub).toBe(0);
    expect(capsFor(st({ cut: 6, weld: 2 }), "Cut").sub).toBe(4);
    expect(capsFor(st({ weld: 6, shp: 4, paint: 3 }), "Welding").sub).toBe(2);
    expect(capsFor(st({ weld: 6, shp: 5, paintExempt: true }), "Welding").sub).toBe(1);
    expect(capsFor(st({ shp: 5, paint: 3 }), "ShotBlast").sub).toBe(2);
    expect(capsFor(st({ shp: 5, delivered: 1, paintExempt: true }), "ShotBlast").sub).toBe(4);
  });
});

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

  it("fills the MOs in order when the group total goes up", () => {
    const g = finsGroup(rows)!;
    // 12 → 18: MO-1 is full, MO-2 takes its last 4, MO-3 takes the other 2
    expect(spreadOverGroup(g.members, 18 - g.current).alloc).toEqual([
      { mo: "MO-2", qty: 4 },
      { mo: "MO-3", qty: 2 },
    ]);
  });

  it("takes a reduction off the LAST MOs first", () => {
    const g = finsGroup(rows)!;
    expect(spreadOverGroup(g.members, 5 - g.current).alloc).toEqual([
      { mo: "MO-2", qty: -2 },
      { mo: "MO-1", qty: -5 },
    ]);
  });

  it("reports what will not fit rather than finning more tanks than exist", () => {
    const g = finsGroup(rows)!;
    const s = spreadOverGroup(g.members, 25 - g.current);
    expect(s.fits).toBe(8); // 20 tanks in all, 12 already finned
    expect(s.left).toBe(5);
  });

  it("can always be cleared back to nothing", () => {
    const g = finsGroup(rows)!;
    expect(spreadOverGroup(g.members, -g.current).left).toBe(0);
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

describe("aheadWithRoom — recording on one MO out of the fill order", () => {
  const g: GroupMember[] = [
    { mo: "A", capAdd: 0, capSub: 10 },
    { mo: "B", capAdd: 4, capSub: 6 },
    { mo: "C", capAdd: Infinity, capSub: 0 },
    { mo: "D", capAdd: 10, capSub: 0 },
  ];

  it("names the MOs ahead that still have room, and not the full ones", () => {
    expect(aheadWithRoom(g, "D")).toEqual([{ mo: "B", room: 4 }, { mo: "C", room: Infinity }]);
    expect(aheadWithRoom(g, "B")).toEqual([]);
  });

  it("names nothing for the first MO or one not in the group", () => {
    expect(aheadWithRoom(g, "A")).toEqual([]);
    expect(aheadWithRoom(g, "Z")).toEqual([]);
  });

  it("says how much still fits, or just that there is room", () => {
    expect(aheadWords({ mo: "B", room: 4 })).toBe("B — 4 still fit");
    expect(aheadWords({ mo: "C", room: Infinity })).toBe("C — still has room");
  });
});

describe("out of the fill order — the words", () => {
  const ahead = [{ mo: "A", room: 4 }, { mo: "B", room: Infinity }];

  it("notes in the Daily log what the row jumped over", () => {
    expect(outOfOrderNote(ahead)).toBe("Recorded out of fill order — before it: A — 4 still fit; B — still has room");
  });

  it("says why it was stopped, and how to go on", () => {
    expect(outOfOrderError("BOM-1", "C", ahead)).toBe("2 MOs come before C on BOM-1 in the fill order and still have room — record on the BOM's merged row, or confirm to record on C anyway.");
    expect(outOfOrderError("BOM-1", "C", [ahead[0]])).toMatch(/^A comes before C on BOM-1 in the fill order and still has room/);
  });

  it("flags the assistant's card line, and says nothing when in order", () => {
    expect(outOfOrderWords(ahead)).toBe(" ⚠ out of fill order: A, B come first");
    expect(outOfOrderWords([])).toBe("");
  });
});

describe("spreadWeekFirst", () => {
  const members: GroupMember[] = [
    { mo: "A", capAdd: 30, capSub: 0 },
    { mo: "B", capAdd: 10, capSub: 0 },
  ];
  const need = new Map([["A", 15], ["B", 10]]);
  it("fills what the week asks of each order first, in the fill order", () => {
    expect(spreadWeekFirst(members, need, 25)).toEqual({ alloc: [{ mo: "A", qty: 15 }, { mo: "B", qty: 10 }], left: 0, fits: 25 });
  });
  it("then fills the orders up to their own room, in the same order", () => {
    expect(spreadWeekFirst(members, need, 40)).toEqual({ alloc: [{ mo: "A", qty: 30 }, { mo: "B", qty: 10 }], left: 0, fits: 40 });
    expect(spreadWeekFirst(members, need, 41)).toMatchObject({ left: 1, fits: 40 });
  });
  it("never gives an order more than its room for the week's sake", () => {
    expect(spreadWeekFirst([{ mo: "A", capAdd: 5, capSub: 0 }, { mo: "B", capAdd: 10, capSub: 0 }], need, 12).alloc).toEqual([{ mo: "A", qty: 5 }, { mo: "B", qty: 7 }]);
  });
  it("takes a correction off the last orders first", () => {
    expect(spreadWeekFirst([{ mo: "A", capAdd: 0, capSub: 5 }, { mo: "B", capAdd: 0, capSub: 2 }], need, -3).alloc).toEqual([{ mo: "B", qty: -2 }, { mo: "A", qty: -1 }]);
  });
});

describe("spreadWeeksFirst — the oldest weekly plan first", () => {
  // fill order A, B, C; the old week asks of C, the new week of A
  const members: GroupMember[] = [m("A", 20), m("B", 20), m("C", 20)];
  const old = new Map([["C", 8]]);
  const fresh = new Map([["A", 10]]);
  it("gives the old week's MOs what it asks before the new week's", () => {
    expect(spreadWeeksFirst(members, [old, fresh], 12).alloc).toEqual([{ mo: "A", qty: 4 }, { mo: "C", qty: 8 }]);
  });
  it("then the newer week, then the rest in the fill order", () => {
    expect(spreadWeeksFirst(members, [old, fresh], 25).alloc).toEqual([{ mo: "A", qty: 17 }, { mo: "C", qty: 8 }]);
  });
  it("does not count an order twice when a newer week lists it again", () => {
    // both weeks ask 10 of A: the second asks for the same pieces, not 10 more
    const both = [new Map([["A", 10]]), new Map([["A", 10]])];
    expect(spreadWeeksFirst([m("A", 30), m("B", 30)], both, 15).alloc).toEqual([{ mo: "A", qty: 15 }]);
    expect(spreadWeeksFirst([m("B", 30), m("A", 30)], both, 15).alloc).toEqual([{ mo: "B", qty: 5 }, { mo: "A", qty: 10 }]);
  });
  it("never gives an MO more than its room", () => {
    expect(spreadWeeksFirst([m("A", 3), m("B", 20)], [new Map([["A", 10]])], 8).alloc).toEqual([{ mo: "A", qty: 3 }, { mo: "B", qty: 5 }]);
  });
  it("takes a correction off the last MOs first", () => {
    expect(spreadWeeksFirst([m("A", 0, 5), m("B", 0, 2)], [old], -3).alloc).toEqual([{ mo: "B", qty: -2 }, { mo: "A", qty: -1 }]);
  });
});
