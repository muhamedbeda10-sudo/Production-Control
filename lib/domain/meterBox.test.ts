import { describe, expect, it } from "vitest";
import { spreadOverGroup } from "./groupSpread";
import { LV_ITEM, LV_PRESS, type LvState } from "./lv";
import {
  LV_ITEMS, MB_PARTS, MB_PART_ITEM, MB_PRESS_PARTS, isLvItem, isLvPartItem, isPressItem, isPressPart, partsOf, lvBoxTotalFromItems, lvCountedStage, lvItemLabel, lvUnitCaps, lvUnitChainError,
  lvUnitFromSums, lvUnitGroupMembers, lvUnitQty, lvUnitRequired, lvUnitStage, lvUnitViolation, itemPerBox, mbBoxesClosed, boxRowsToLower, lvItemLabelCounted, mbKindOf, mbKindOfProduct, mbPartName, mbPartNameCounted,
  partPerBox, partPerBoxTag, partPerBoxWords,
} from "./meterBox";

/** Ledger sums as a lookup: { "MB-BOX|Punching": 5, "PNL|Delivered": 2 }. */
const sums = (m: Record<string, number>) => (item: string, dept: string) => m[`${item}|${dept}`] ?? 0;
/** Every part's own rows at a stage, enough for `boxes` boxes — a part's pieces are what one box takes of it. */
const every = (m: Record<string, number>, dept: string, boxes: number) => {
  for (const p of MB_PARTS) m[`${MB_PART_ITEM[p]}|${dept}`] = boxes * partPerBox(p);
};

describe("which orders are made part by part", () => {
  it("reads Double and Single off the meter boxes' product, and leaves the rest one piece", () => {
    expect(mbKindOfProduct("DMB GI V2.3")).toBe("D");
    expect(mbKindOfProduct("DMB Repair")).toBe("D");
    expect(mbKindOfProduct("SMB GI V2.1")).toBe("S");
    expect(mbKindOfProduct("smb repair")).toBe("S");
    expect(mbKindOfProduct("CTMB")).toBeNull();
    expect(mbKindOfProduct("Remote MB")).toBeNull();
    expect(mbKindOfProduct("USS")).toBe("U");
    expect(mbKindOfProduct("LSS")).toBeNull();
    expect(mbKindOfProduct(null)).toBeNull();
  });

  it("splits only the meter boxes' plan by product, and lets the planner overrule it", () => {
    expect(mbKindOf({ family: "MB", product: "DMB GI V2.3" })).toBe("D");
    expect(mbKindOf({ family: "", product: "DMB GI V2.3" })).toBeNull(); // a panel plan's order
    expect(mbKindOf({ family: "MB", product: "DMB GI V2.3", mbKind: "N" })).toBeNull();
    expect(mbKindOf({ family: "MB", product: "CTMB", mbKind: "S" })).toBe("S");
    expect(mbKindOf({ family: "MB", product: "SMB", mbKind: "D" })).toBe("D");
  });
});

describe("the parts' codes and names", () => {
  it("keeps eight parts apart from the transformers' codes and the panel's", () => {
    expect(MB_PARTS).toHaveLength(8);
    expect(LV_ITEMS).toEqual([LV_ITEM, ...MB_PARTS.map((p) => MB_PART_ITEM[p]), "USS-SKID", "USS-CASE"]);
    expect(isLvPartItem("MB")).toBe(false); // the transformers' monobloc box
    expect(isLvItem("MB")).toBe(false);
    expect(isLvItem("PNL")).toBe(true);
    expect(isLvItem("MB-DOOR")).toBe(true);
  });

  it("names a part the way the drawing does, double or single", () => {
    expect(mbPartName("BOX", "D")).toBe("DM Box assy");
    expect(mbPartName("BOX", "S")).toBe("SM Box assy");
    expect(mbPartName("DOOR", "D")).toBe("Main doors");
    expect(mbPartName("HNG", "S")).toBe("Hinge cover");
    expect(mbPartName("INS", "D")).toBe("DM Insulation cover 2.1");
    expect(mbPartName("INS", "S")).toBe("SM Insulation cover");
    expect(lvItemLabel("MB-GLS", "D")).toBe("DM Door glass holder");
    expect(lvItemLabel(LV_ITEM, null)).toBe("Panel");
    expect(lvItemLabel(LV_ITEM, "S")).toBe("Whole box");
  });
});

describe("a meter box's position, part by part", () => {
  it("stands where its slowest part does", () => {
    const m: Record<string, number> = {};
    every(m, "Punching", 10);
    every(m, "Bending", 6);
    for (const p of MB_PRESS_PARTS) m[`${MB_PART_ITEM[p]}|${LV_PRESS}`] = 10; // the box and the bottom cover, pressed too
    m["MB-INS|Punching"] = 4;
    m["MB-INS|Bending"] = 4;
    const u = lvUnitFromSums(20, sums(m), "D");
    expect(u.parts).toHaveLength(8);
    expect(u.state).toEqual({ required: 20, punch: 4, bend: 4, paint: 0, delivered: 0 });
    expect(u.parts!.find((p) => p.part === "BOX")!.state.punch).toBe(10);
  });

  it("counts a whole-box record on every part — the records made before the split", () => {
    const u = lvUnitFromSums(20, sums({ "PNL|Punching": 5, "MB-BOX|Punching": 3, "PNL|Delivered": 1 }), "S");
    // the box assy is pressed after its punch: the whole-box rows punched AND pressed 5, its own row punched 3 more
    expect(u.parts!.find((p) => p.part === "BOX")!.state).toMatchObject({ punched: 8, punch: 5 });
    expect(u.parts!.find((p) => p.part === "DOOR")!.state.punch).toBe(5);
    expect(u.state.punch).toBe(5);
    expect(u.state.delivered).toBe(1);
    expect(u.parts!.every((p) => p.state.delivered === 1)).toBe(true);
  });

  it("reads a panel as before, without parts", () => {
    const u = lvUnitFromSums(10, sums({ "PNL|Punching": 7, "PNL|Painting": 2 }), null);
    expect(u.parts).toBeNull();
    expect(u.state).toEqual({ required: 10, punch: 7, bend: 0, paint: 2, delivered: 0 });
  });

  it("caps each stage the way the tracker shows it", () => {
    const u = lvUnitFromSums(5, sums({ "PNL|Punching": 9 }), "D", (v, ordered) => Math.min(v, ordered));
    expect(u.state.punch).toBe(5);
    // a part is held to what is ordered of IT: the boxes times what one box takes
    expect(u.parts!.find((p) => p.part === "HNG")!.state.punch).toBe(15);
    expect(u.parts!.find((p) => p.part === "BOX")!.state).toMatchObject({ punched: 5, punch: 5 });
  });
});

describe("the chain, part by part", () => {
  const u = (() => {
    const m: Record<string, number> = {};
    every(m, "Punching", 6);
    for (const p of MB_PRESS_PARTS) m[`${MB_PART_ITEM[p]}|${LV_PRESS}`] = 6; // punched and pressed
    m["MB-BOX|Bending"] = 4;
    return lvUnitFromSums(10, sums(m), "D");
  })();

  it("lets each part take only what its own stage before finished", () => {
    expect(lvUnitChainError(u, "MB-BOX", "Bending", 2, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, "MB-BOX", "Bending", 3, "MO-1", "D")).toMatch(/DM Box assy.*only 6 pressed/);
    expect(lvUnitChainError(u, "MB-DOOR", "Bending", 7, "MO-1", "D")).toMatch(/Main doors.*only 6 punched/);
    expect(lvUnitChainError(u, "MB-DOOR", "Punching", 5, "MO-1", "D")).toMatch(/order is for 10/);
  });

  it("delivers the box whole, never a part", () => {
    expect(lvUnitChainError(u, "MB-BOX", "Delivered", 1, "MO-1", "D")).toMatch(/delivered whole/);
  });

  it("moves a whole-box record on every part, as far as the tightest one allows", () => {
    expect(lvUnitCaps(u, "Punching")).toEqual({ add: 4, sub: 2 }); // the box assy is bent 4 of its 6
    expect(lvUnitCaps(u, "Bending")).toEqual({ add: 2, sub: 0 }); // the box assy has 2 more to bend, the doors none to give back
    expect(lvUnitChainError(u, LV_ITEM, "Punching", 5, "MO-1", "D")).toMatch(/order is for 10/);
    expect(lvUnitChainError(u, LV_ITEM, "Punching", 4, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, LV_ITEM, "Bending", 2, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, LV_ITEM, "Bending", 3, "MO-1", "D")).toMatch(/DM Box assy would have 7 bent but only 6 pressed/);
  });

  it("reads a stage's total off the row a cell sits on", () => {
    expect(lvUnitStage(u, "MB-BOX", "Bending")).toBe(4);
    expect(lvUnitStage(u, LV_ITEM, "Bending")).toBe(0);
    expect(lvUnitStage(u, "MB-NOPE", "Bending")).toBe(0);
  });

  it("refuses a part on a panel", () => {
    const panel = lvUnitFromSums(10, sums({}), null);
    expect(lvUnitChainError(panel, "MB-BOX", "Punching", 1, "MO-2")).toMatch(/not made of Box assy/);
  });

  it("judges a whole state: each part's chain, then the box's delivery against its fewest painted", () => {
    expect(lvUnitViolation(u, "MO-1", "D")).toBeNull();
    const bad = lvUnitFromSums(10, sums({ "MB-BOX|Bending": 2 }), "D");
    expect(lvUnitViolation(bad, "MO-1", "D")).toMatch(/DM Box assy.*2 bent but only 0 pressed/);
    expect(lvUnitViolation(lvUnitFromSums(10, sums({ "MB-DOOR|Bending": 2 }), "D"), "MO-1", "D")).toMatch(/Main doors.*2 bent but only 0 punched/);
    const m: Record<string, number> = { "PNL|Punching": 5, "PNL|Bending": 5, "MB-BOX|Painting": 3, "PNL|Delivered": 1 };
    expect(lvUnitViolation(lvUnitFromSums(10, sums(m), "D"), "MO-1", "D")).toMatch(/1 delivered but only 0 boxes have every part/);
  });

  it("spreads a merged row's figure over boxes and panels by each one's room", () => {
    const panel = { mo: "P", state: { required: 10, punch: 8, bend: 0, paint: 0, delivered: 0 } as LvState };
    const box = { mo: "B", ...u };
    const spread = spreadOverGroup(lvUnitGroupMembers([panel, box], "Punching"), 6);
    expect(spread.alloc).toEqual([{ mo: "P", qty: 2 }, { mo: "B", qty: 4 }]);
  });

  it("gives an order on hold no room in a merged row — nothing lands on it and nothing comes off it", () => {
    const state = (punch: number): LvState => ({ required: 10, punch, bend: 0, paint: 0, delivered: 0 });
    const held = { mo: "H", state: state(4), hold: { onHold: true } };
    const free = { mo: "F", state: state(4), hold: { onHold: false } };
    expect(lvUnitGroupMembers([held, free], "Punching")).toEqual([{ mo: "H", capAdd: 0, capSub: 0 }, { mo: "F", capAdd: 6, capSub: 4 }]);
    // first in the fill order, the held order is passed over
    expect(spreadOverGroup(lvUnitGroupMembers([held, free], "Punching"), 5).alloc).toEqual([{ mo: "F", qty: 5 }]);
    // last in the fill order, a correction does not come off it
    expect(spreadOverGroup(lvUnitGroupMembers([free, held], "Punching"), -3).alloc).toEqual([{ mo: "F", qty: -3 }]);
    expect(spreadOverGroup(lvUnitGroupMembers([free, held], "Punching"), 7)).toMatchObject({ left: 1, fits: 6 });
  });
});

describe("the box and the bottom cover, pressed after their punch", () => {
  const part = (u: ReturnType<typeof lvUnitFromSums>, code: string) => u.parts!.find((p) => p.part === code)!.state;
  /** Every part punched 8; the box assy pressed 5 and bent 3, the bottom cover pressed 8. */
  const u = (() => {
    const m: Record<string, number> = {};
    every(m, "Punching", 8);
    m[`MB-BOX|${LV_PRESS}`] = 5;
    m[`MB-BTM|${LV_PRESS}`] = 8;
    m["MB-BOX|Bending"] = 3;
    return lvUnitFromSums(10, sums(m), "D");
  })();

  it("names the two parts, and no other", () => {
    expect(MB_PRESS_PARTS).toEqual(["BOX", "BTM"]);
    expect(MB_PARTS.filter(isPressPart)).toEqual(["BOX", "BTM"]);
    expect(isPressItem("MB-BOX")).toBe(true);
    expect(isPressItem("MB-BTM")).toBe(true);
    expect(isPressItem("MB-DOOR")).toBe(false);
    expect(isPressItem(LV_ITEM)).toBe(false);
    expect(isPressItem("USS-CASE")).toBe(false);
  });

  it("carries both steps on them: punched, and pressed — what bending can take", () => {
    expect(part(u, "BOX")).toEqual({ required: 10, punched: 8, punch: 5, bend: 3, paint: 0, delivered: 0 });
    expect(part(u, "BTM")).toMatchObject({ punched: 8, punch: 8 });
    expect(part(u, "DOOR").punched).toBeUndefined();
    // the box is through punching as far as its slowest part is: the box assy's press
    expect(u.state.punch).toBe(5);
    expect(u.state.punched).toBeUndefined();
    // a USS panel's parts are punched in one step
    expect(lvUnitFromSums(4, sums({ "USS-SKID|Punching": 2 }), "U").parts!.every((p) => p.state.punched === undefined)).toBe(true);
  });

  it("reads each step's own total off the part's row", () => {
    expect(lvUnitStage(u, "MB-BOX", "Punching")).toBe(8);
    expect(lvUnitStage(u, "MB-BOX", LV_PRESS)).toBe(5);
    expect(lvUnitStage(u, "MB-DOOR", "Punching")).toBe(8);
    expect(lvUnitStage(u, LV_ITEM, "Punching")).toBe(5); // the whole box
  });

  it("presses only what is punched, and bends only what is pressed", () => {
    expect(lvUnitChainError(u, "MB-BOX", LV_PRESS, 3, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, "MB-BOX", LV_PRESS, 4, "MO-1", "D")).toMatch(/DM Box assy would have 9 pressed but only 8 punched/);
    expect(lvUnitChainError(u, "MB-BOX", "Bending", 2, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, "MB-BOX", "Bending", 3, "MO-1", "D")).toMatch(/would have 6 bent but only 5 pressed/);
    // the punch goes up to the order, and down to what is pressed
    expect(lvUnitChainError(u, "MB-BOX", "Punching", 2, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, "MB-BOX", "Punching", 3, "MO-1", "D")).toMatch(/would have 11 punched but the order is for 10/);
    expect(lvUnitChainError(u, "MB-BOX", "Punching", -3, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, "MB-BOX", "Punching", -4, "MO-1", "D")).toMatch(/cannot drop below 5 punched — 5 already went on to pressing/);
    // the press comes down to what is bent
    expect(lvUnitChainError(u, "MB-BOX", LV_PRESS, -2, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, "MB-BOX", LV_PRESS, -3, "MO-1", "D")).toMatch(/cannot drop below 3 pressed — 3 already went on to bending/);
  });

  it("takes a press on those two parts only — never on another part, a whole box or a panel", () => {
    expect(lvUnitChainError(u, "MB-DOOR", LV_PRESS, 1, "MO-1", "D")).toMatch(/Main doors is not pressed/);
    expect(lvUnitChainError(u, LV_ITEM, LV_PRESS, 1, "MO-1", "D")).toMatch(/MO-1 is not pressed/);
    const panel = lvUnitFromSums(10, sums({ "PNL|Punching": 4 }), null);
    expect(lvUnitChainError(panel, LV_ITEM, LV_PRESS, 1, "MO-2")).toMatch(/not pressed/);
  });

  it("punches and presses with a whole-box record: up by the punch's room, down by the press's", () => {
    // up: every part has 2 more to punch; down: the box assy has 2 pressed and not bent
    expect(lvUnitCaps(u, "Punching")).toEqual({ add: 2, sub: 2 });
    expect(lvUnitChainError(u, LV_ITEM, "Punching", 2, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, LV_ITEM, "Punching", 3, "MO-1", "D")).toMatch(/would have 11 punched but the order is for 10/);
    expect(lvUnitChainError(u, LV_ITEM, "Punching", -2, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, LV_ITEM, "Punching", -3, "MO-1", "D")).toMatch(/DM Box assy cannot drop below 3 pressed/);
    // a whole-box row counts for the punch and the press alike
    const whole = lvUnitFromSums(10, sums({ "PNL|Punching": 4, "MB-BOX|Punching": 2, [`MB-BOX|${LV_PRESS}`]: 1 }), "S");
    expect(part(whole, "BOX")).toMatchObject({ punched: 6, punch: 5 });
    expect(part(whole, "BTM")).toMatchObject({ punched: 4, punch: 4 });
    expect(whole.state.punch).toBe(4);
  });

  it("judges the whole state with the press in the chain", () => {
    expect(lvUnitViolation(u, "MO-1", "D")).toBeNull();
    const overPressed = lvUnitFromSums(10, sums({ "MB-BOX|Punching": 2, [`MB-BOX|${LV_PRESS}`]: 3 }), "D");
    expect(lvUnitViolation(overPressed, "MO-1", "D")).toMatch(/DM Box assy would have 3 pressed but only 2 punched/);
    // punched and bent with no press recorded: the bending hangs
    const notPressed = lvUnitFromSums(10, sums({ "MB-BTM|Punching": 4, "MB-BTM|Bending": 1 }), "D");
    expect(lvUnitViolation(notPressed, "MO-1", "D")).toMatch(/DM Bottom cover assy would have 1 bent but only 0 pressed/);
    const overPunched = lvUnitFromSums(10, sums({ "MB-BOX|Punching": 11 }), "D");
    expect(lvUnitViolation(overPunched, "MO-1", "D")).toMatch(/is for 10 — punched would reach 11/);
  });

  it("counts a pressed part at punching with its press, on the figures of what was made", () => {
    expect(lvCountedStage("MB-BOX", LV_PRESS)).toBe("Punching");
    expect(lvCountedStage("MB-BOX", "Punching")).toBeNull(); // punched, not through punching yet
    expect(lvCountedStage("MB-BTM", "Bending")).toBe("Bending");
    expect(lvCountedStage("MB-DOOR", "Punching")).toBe("Punching");
    expect(lvCountedStage("MB-DOOR", LV_PRESS)).toBeNull(); // no such step on it
    expect(lvCountedStage(LV_ITEM, "Punching")).toBe("Punching"); // a whole box punches and presses
    expect(lvCountedStage(LV_ITEM, "Delivered")).toBe("Delivered");
    expect(lvCountedStage(LV_ITEM, "Cut")).toBeNull();
  });
});

describe("a meter box on the figures", () => {
  it("counts a part as an eighth of a box, and a panel or whole box whole", () => {
    expect(lvUnitQty("MB-BOX", 8)).toBe(1);
    expect(lvUnitQty(LV_ITEM, 3)).toBe(3);
  });

  it("closes in the ERP only the boxes a part's painting completes", () => {
    /** Every part painted for `boxes` boxes, but the inner top door for `itd` and the hinge covers `hng` pieces. */
    const painted = (boxes: number, itd: number, hng: number) => {
      const m: Record<string, number> = {};
      for (const d of ["Punching", "Bending", "Painting"]) every(m, d, boxes);
      for (const p of MB_PRESS_PARTS) m[`${MB_PART_ITEM[p]}|${LV_PRESS}`] = boxes;
      m["MB-ITD|Painting"] = itd;
      m["MB-HNG|Painting"] = hng;
      return lvUnitFromSums(10, sums(m), "D").parts!;
    };
    expect(mbBoxesClosed(painted(5, 3, 15), "MB-ITD", 4)).toBe(2); // the laggard catches up to 5
    expect(mbBoxesClosed(painted(5, 3, 15), "MB-BOX", 4)).toBe(0); // another part is behind
    expect(mbBoxesClosed(painted(0, 0, 0), "MB-BTM", 3)).toBe(0);
    expect(mbBoxesClosed([], "MB-BOX", 3)).toBe(0);
    expect(mbBoxesClosed(painted(5, 5, 15), "USS-SKID", 3)).toBe(0); // no part of this order
    // three hinge covers make a box: 9 of them are 3 boxes, and two more pieces close nothing
    expect(mbBoxesClosed(painted(5, 5, 9), "MB-HNG", 2)).toBe(0);
    expect(mbBoxesClosed(painted(5, 5, 9), "MB-HNG", 3)).toBe(1);
    expect(mbBoxesClosed(painted(5, 5, 9), "MB-HNG", 30)).toBe(2); // the other parts stop it at 5
  });

  it("takes the boxes a part's take-back un-closes off the newest rows nobody worked", () => {
    // newest first: 3 open, 4 worked (an MO typed), 5 open
    const rows = [{ id: 30, qty: 3, open: true }, { id: 20, qty: 4, open: false }, { id: 10, qty: 5, open: true }];
    expect(boxRowsToLower(rows, 2)).toEqual({ lower: [{ id: 30, qty: 1 }], stuck: 0 });
    expect(boxRowsToLower(rows, 5)).toEqual({ lower: [{ id: 30, qty: 0 }, { id: 10, qty: 3 }], stuck: 0 });
    // more than the open rows hold: the rest is on a worked row, and nothing takes it
    expect(boxRowsToLower(rows, 9)).toEqual({ lower: [{ id: 30, qty: 0 }, { id: 10, qty: 0 }], stuck: 1 });
    expect(boxRowsToLower(rows, 0)).toEqual({ lower: [], stuck: 0 });
  });

  it("counts an order's boxes at a stage from its sums per item", () => {
    expect(lvBoxTotalFromItems(new Map([["PNL", 4]]))).toBe(4); // a panel
    const all = Object.fromEntries(MB_PARTS.map((p) => [MB_PART_ITEM[p], 3 * partPerBox(p)]));
    expect(lvBoxTotalFromItems({ ...all, PNL: 2 })).toBe(5);
    expect(lvBoxTotalFromItems({ ...all, "MB-INS": 1 })).toBe(1);
    expect(lvBoxTotalFromItems({ ...all, "MB-HNG": 8 })).toBe(2); // 8 hinge covers are 2 boxes
    expect(lvBoxTotalFromItems({ ...all, "MB-GLS": 5 })).toBe(2); // 5 glass holders are 2 boxes
  });
});

describe("three hinge covers and two door glass holders a box", () => {
  const part = (u: ReturnType<typeof lvUnitFromSums>, code: string) => u.parts!.find((p) => p.part === code)!.state;

  it("names what one box takes: 3 and 2, one of every other part — Double and Single alike, and a USS panel's", () => {
    expect(MB_PARTS.map(partPerBox)).toEqual([1, 1, 1, 1, 1, 3, 2, 1]);
    expect(partsOf("U").map(partPerBox)).toEqual([1, 1]);
    expect(partPerBoxTag("HNG")).toBe("×3");
    expect(partPerBoxTag("GLS")).toBe("×2");
    expect(partPerBoxTag("DOOR")).toBeNull();
    expect(partPerBoxWords("HNG", "D")).toBe("3 per box — counted in pieces");
    expect(partPerBoxWords("BOX", "D")).toBeNull();
    expect(mbPartNameCounted("HNG", "S")).toBe("Hinge cover ×3");
    expect(mbPartNameCounted("GLS", "D")).toBe("DM Door glass holder ×2");
    expect(mbPartNameCounted("BOX", "D")).toBe("DM Box assy");
    // off a ledger item code: a panel, a whole box and any other part are one
    expect(["MB-HNG", "MB-GLS", "MB-BOX", LV_ITEM, "TN"].map(itemPerBox)).toEqual([3, 2, 1, 1, 1]);
    expect(lvItemLabelCounted("MB-HNG", "D")).toBe("Hinge cover ×3");
    expect(lvItemLabelCounted("MB-DOOR", "D")).toBe("Main doors");
    expect(lvItemLabelCounted(LV_ITEM, "D")).toBe("Whole box");
  });

  it("orders the part in its own pieces: the boxes times what one box takes", () => {
    for (const kind of ["D", "S"] as const) {
      const u = lvUnitFromSums(2000, sums({}), kind);
      expect(part(u, "HNG").required).toBe(6000);
      expect(part(u, "GLS").required).toBe(4000);
      expect(part(u, "DOOR").required).toBe(2000);
      expect(u.state.required).toBe(2000);
      expect(lvUnitRequired(u, "MB-HNG")).toBe(6000);
      expect(lvUnitRequired(u, LV_ITEM)).toBe(2000);
    }
    // an order with no quantity stays unbounded
    expect(part(lvUnitFromSums(0, sums({}), "D"), "HNG").required).toBe(0);
  });

  it("takes the part's own pieces up to its order, and no further", () => {
    const u = lvUnitFromSums(2000, sums({ "MB-HNG|Punching": 5990, "MB-GLS|Punching": 100 }), "D");
    expect(lvUnitStage(u, "MB-HNG", "Punching")).toBe(5990);
    expect(lvUnitChainError(u, "MB-HNG", "Punching", 10, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, "MB-HNG", "Punching", 11, "MO-1", "D")).toMatch(/Hinge cover would have 6001 punched but the order is for 6000 — max extra now: 10/);
    expect(lvUnitChainError(u, "MB-GLS", "Punching", 3900, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, "MB-GLS", "Punching", 3901, "MO-1", "D")).toMatch(/DM Door glass holder would have 4001 punched but the order is for 4000/);
    expect(lvUnitChainError(u, "MB-HNG", "Bending", 5991, "MO-1", "D")).toMatch(/only 5990 punched/);
    expect(lvUnitViolation(u, "MO-1", "D")).toBeNull();
    expect(lvUnitViolation(lvUnitFromSums(2000, sums({ "MB-HNG|Punching": 6001 }), "D"), "MO-1", "D")).toMatch(/Hinge cover is for 6000 — punched would reach 6001/);
  });

  it("counts a whole-box record as three hinge covers and two glass holders", () => {
    const u = lvUnitFromSums(20, sums({ "PNL|Punching": 5, "MB-HNG|Punching": 4, "MB-GLS|Punching": 1 }), "S");
    expect(part(u, "HNG").punch).toBe(19); // 5 boxes × 3, and 4 of its own
    expect(part(u, "GLS").punch).toBe(11); // 5 boxes × 2, and 1 of its own
    expect(part(u, "DOOR").punch).toBe(5);
    expect(u.state.punch).toBe(5);
  });

  it("stands the box where the part's pieces make whole boxes", () => {
    const m: Record<string, number> = {};
    every(m, "Punching", 10);
    for (const p of MB_PRESS_PARTS) m[`${MB_PART_ITEM[p]}|${LV_PRESS}`] = 10;
    m["MB-HNG|Punching"] = 20; // 6 boxes and two covers over
    m["MB-GLS|Punching"] = 15; // 7 boxes and one holder over
    const u = lvUnitFromSums(10, sums(m), "D");
    expect(u.state.punch).toBe(6);
    m["MB-HNG|Punching"] = 30;
    expect(lvUnitFromSums(10, sums(m), "D").state.punch).toBe(7);
  });

  it("moves a whole-box record by what one box takes of each part", () => {
    const m: Record<string, number> = {};
    every(m, "Punching", 6);
    for (const p of MB_PRESS_PARTS) m[`${MB_PART_ITEM[p]}|${LV_PRESS}`] = 6;
    m["MB-HNG|Punching"] = 22; // 30 ordered: room for 8 pieces — 2 whole boxes
    m["MB-HNG|Bending"] = 5; // 17 punched and not bent — 5 whole boxes to give back
    const u = lvUnitFromSums(10, sums(m), "D");
    expect(lvUnitCaps(u, "Punching")).toEqual({ add: 2, sub: 5 });
    expect(lvUnitChainError(u, LV_ITEM, "Punching", 2, "MO-1", "D")).toBeNull();
    // refused by the hinge covers: the sentence says its figures are that part's pieces
    expect(lvUnitChainError(u, LV_ITEM, "Punching", 3, "MO-1", "D")).toMatch(/Hinge cover would have 31 punched but the order is for 30 — max extra now: 8\. A box takes 3 of them — these figures are its pieces\./);
    expect(lvUnitChainError(u, LV_ITEM, "Punching", -5, "MO-1", "D")).toBeNull();
    expect(lvUnitChainError(u, LV_ITEM, "Punching", -6, "MO-1", "D")).toMatch(/Hinge cover cannot drop below 5 punched/);
    // a merged row's spread gives the box its whole boxes' room
    expect(lvUnitGroupMembers([{ mo: "B", ...u }], "Punching")).toEqual([{ mo: "B", capAdd: 2, capSub: 5 }]);
  });

  it("delivers only the boxes every part is painted for, by its pieces", () => {
    const m: Record<string, number> = { "PNL|Delivered": 3 };
    for (const d of ["Punching", "Bending", "Painting"]) every(m, d, 3);
    for (const p of MB_PRESS_PARTS) m[`${MB_PART_ITEM[p]}|${LV_PRESS}`] = 3;
    expect(lvUnitViolation(lvUnitFromSums(10, sums(m), "D"), "MO-1", "D")).toBeNull();
    m["MB-HNG|Painting"] = 8; // two boxes and two covers
    expect(lvUnitViolation(lvUnitFromSums(10, sums(m), "D"), "MO-1", "D")).toMatch(/3 delivered but only 2 boxes have every part painted/);
  });

  it("counts a hinge cover as a third of its eighth of a box, a glass holder as half", () => {
    expect(lvUnitQty("MB-HNG", 24)).toBe(1);
    expect(lvUnitQty("MB-GLS", 16)).toBe(1);
    expect(lvUnitQty("MB-HNG", 3)).toBeCloseTo(lvUnitQty("MB-DOOR", 1));
    // a box's worth of every part is one box
    expect(MB_PARTS.reduce((n, p) => n + lvUnitQty(MB_PART_ITEM[p], partPerBox(p)), 0)).toBeCloseTo(1);
  });
});

describe("a USS panel, skid and case", () => {
  it("is made of its skid and case on the panels' plan, and stays one piece elsewhere or when the planner says so", () => {
    expect(mbKindOf({ family: "", product: "USS" })).toBe("U");
    expect(mbKindOf({ family: "", product: "LSS" })).toBeNull();
    expect(mbKindOf({ family: "MB", product: "USS" })).toBeNull();
    expect(mbKindOf({ family: "", product: "USS", mbKind: "N" })).toBeNull();
    expect(mbKindOf({ family: "", product: "LSS", mbKind: "U" })).toBe("U");
    expect(partsOf("U")).toEqual(["SKID", "CASE"]);
    expect(partsOf("D")).toHaveLength(8);
  });

  it("names its parts and its whole", () => {
    expect(lvItemLabel("USS-SKID", "U")).toBe("Skid");
    expect(lvItemLabel("USS-CASE", null)).toBe("Case");
    expect(lvItemLabel(LV_ITEM, "U")).toBe("Whole panel");
    expect(isLvPartItem("USS-SKID")).toBe(true);
  });

  it("reads where its slower part stands, the panel's earlier rows on both", () => {
    const u = lvUnitFromSums(10, sums({ "PNL|Punching": 4, "USS-SKID|Punching": 3, "USS-CASE|Punching": 1 }), "U");
    expect(u.parts!.map((p) => [p.item, p.state.punch])).toEqual([["USS-SKID", 7], ["USS-CASE", 5]]);
    expect(u.state.punch).toBe(5);
    expect(lvUnitChainError(u, "MB-BOX", "Punching", 1, "MO-3", "U")).toMatch(/not made of Box assy/);
    expect(lvUnitChainError(u, "USS-SKID", "Delivered", 1, "MO-3", "U")).toMatch(/panel is delivered whole/);
  });

  it("counts a skid or a case as half a panel, and a panel's total by its own two parts", () => {
    expect(lvUnitQty("USS-CASE", 4)).toBe(2);
    expect(lvBoxTotalFromItems({ PNL: 1, "USS-SKID": 5, "USS-CASE": 3 })).toBe(4);
    expect(lvBoxTotalFromItems({ PNL: 1, "USS-SKID": 5 })).toBe(1); // the case has none of its own yet
  });
});
