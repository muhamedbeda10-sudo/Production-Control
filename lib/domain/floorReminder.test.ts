import { describe, expect, it } from "vitest";
import {
  isReminderPair, missingSum, pickReminderOption, reminderLeft, reminderLvOption, reminderTab, reminderTakesRecords, reminderTrOption, reminderDeptLabel, reminderHref, reminderItemError, reminderItemLabel, reminderLedgerKeys, reminderMissing, reminderOutcome, reminderPermKey,
  reminderProgress, reminderQtyError, reminderReceivers, reminderRecordLinks, reminderSentence, reminderSettled, reminderTargets, reminderTitle, reminderWhat, remindersOverlap,
} from "./floorReminder";

describe("who can be reminded", () => {
  it("a department reminds the ones before it on its line, the nearest first", () => {
    expect(reminderTargets("TR", "Cut")).toEqual([]);
    expect(reminderTargets("TR", "Welding")).toEqual(["Cut"]);
    expect(reminderTargets("TR", "ShotBlast")).toEqual(["Welding", "Cut"]);
    expect(reminderTargets("TR", "Painting")).toEqual(["ShotBlast", "Welding", "Cut"]);
    expect(reminderTargets("LV", "Punching")).toEqual([]);
    expect(reminderTargets("LV", "Bending")).toEqual(["Punching"]);
    expect(reminderTargets("LV", "Painting")).toEqual(["Bending", "Punching"]);
  });

  it("a department of the other line, or one that is not on the line, reminds nobody", () => {
    expect(reminderTargets("LV", "Welding")).toEqual([]);
    expect(reminderTargets("TR", "Bending")).toEqual([]);
    expect(reminderTargets("TR", "Delivered")).toEqual([]);
  });

  it("only a department before the sender is a pair", () => {
    expect(isReminderPair("TR", "Welding", "Cut")).toBe(true);
    expect(isReminderPair("TR", "Painting", "Cut")).toBe(true);
    expect(isReminderPair("TR", "Cut", "Welding")).toBe(false);
    expect(isReminderPair("TR", "Welding", "Welding")).toBe(false);
    expect(isReminderPair("LV", "Painting", "Bending")).toBe(true);
    expect(isReminderPair("LV", "Bending", "Cut")).toBe(false);
  });

  it("every department but a line's last can be reminded", () => {
    expect(reminderReceivers("TR")).toEqual(["Cut", "Welding", "ShotBlast"]);
    expect(reminderReceivers("LV")).toEqual(["Punching", "Bending"]);
  });
});

describe("names, keys and pages", () => {
  it("names a department as its Floor page does", () => {
    expect(reminderDeptLabel("TR", "Cut")).toBe("Fabrication");
    expect(reminderDeptLabel("TR", "ShotBlast")).toBe("Shot Blast");
    expect(reminderDeptLabel("LV", "Bending")).toBe("LV Bending");
  });

  it("the key that records the department sends and receives", () => {
    expect(reminderPermKey("TR", "Cut")).toBe("cut.edit");
    expect(reminderPermKey("TR", "Welding")).toBe("welding.edit");
    expect(reminderPermKey("TR", "ShotBlast")).toBe("tracker.shp");
    expect(reminderPermKey("TR", "Painting")).toBe("painting.edit");
    expect(reminderPermKey("LV", "Punching")).toBe("lv.punching");
    expect(reminderPermKey("LV", "Painting")).toBe("lv.painting");
  });

  it("knows the screen a department's Floor page is, as the tab catalogue names it", () => {
    expect(reminderTab("TR", "Cut")).toBe("worklist.cut");
    expect(reminderTab("TR", "ShotBlast")).toBe("worklist.shotblast");
    expect(reminderTab("TR", "Painting")).toBe("worklist.painting");
    expect(reminderTab("LV", "Painting")).toBe("worklist.lv-painting");
    expect(reminderTab("LV", "Punching")).toBe("worklist.punching");
    expect(reminderTab("LV", "Bending")).toBe("worklist.bending");
  });

  it("a Floor page's address carries its line", () => {
    expect(reminderHref("TR", "ShotBlast")).toBe("/worklist/shotblast?line=TR");
    expect(reminderHref("LV", "Painting")).toBe("/worklist/painting?line=LV");
  });

  it("a first stage is recorded on the Plan Tracker too — the panels' Punching there alone", () => {
    expect(reminderRecordLinks("TR", "Welding").map((l) => l.href)).toEqual(["/worklist/welding?line=TR"]);
    expect(reminderRecordLinks("TR", "Cut").map((l) => l.href)).toEqual(["/worklist/cut?line=TR", "/tracker?line=TR"]);
    expect(reminderRecordLinks("LV", "Punching")).toEqual([{ label: "LV Plan Tracker", href: "/tracker?line=LV" }]);
    expect(reminderRecordLinks("LV", "Bending")).toEqual([{ label: "Floor → LV Bending", href: "/worklist/bending?line=LV" }]);
  });

  it("names the item in words", () => {
    expect(reminderItemLabel("TR", "TN")).toBe("Tank");
    expect(reminderItemLabel("LV", "PNL")).toBe("Panel");
  });
});

describe("what a reminder can be about", () => {
  it("refuses what is no component, and the core frame at Painting", () => {
    expect(reminderItemError("TR", "Welding", "Cut", "TN")).toBeNull();
    expect(reminderItemError("TR", "Welding", "Cut", "XX")).toMatch(/component/);
    expect(reminderItemError("TR", "Painting", "ShotBlast", "CF")).toMatch(/shot blasted, not painted/);
    expect(reminderItemError("TR", "ShotBlast", "Welding", "CF")).toBeNull();
    expect(reminderItemError("LV", "Bending", "Punching", "PNL")).toBeNull();
    expect(reminderItemError("LV", "Bending", "Punching", "TN")).toMatch(/panel/);
  });

  it("reads a transformer component's own records, and a panel's as its tracker does", () => {
    expect(reminderLedgerKeys("TR", "Cut", "TN")).toEqual([["TN", "Cut", 1]]);
    expect(reminderLedgerKeys("LV", "Punching", "PNL")).toEqual([["PNL", "Punching", 1]]);
    // a part: a whole-box record counts for it; a pressed part is through punching once pressed
    expect(reminderLedgerKeys("LV", "Bending", "MB-DOOR")).toEqual([["PNL", "Bending", 1], ["MB-DOOR", "Bending", 1]]);
    expect(reminderLedgerKeys("LV", "Punching", "MB-BOX")).toEqual([["PNL", "Punching", 1], ["MB-BOX", "Pressing", 1]]);
    // a box takes three hinge covers: a whole-box record counts three of them
    expect(reminderLedgerKeys("LV", "Bending", "MB-HNG")).toEqual([["PNL", "Bending", 3], ["MB-HNG", "Bending", 1]]);
  });

  it("reads what a department has left to record of an order", () => {
    expect(reminderMissing(10, 10, 4)).toBe(6);
    expect(reminderMissing(10, 10, 12)).toBe(0);
    // the outsourced share is never made in-house — an item made wholly outside has nothing left
    expect(reminderMissing(10, 7, 4)).toBe(3);
    expect(reminderMissing(10, 0, 0)).toBe(0);
    // an order with no quantity has no ceiling
    expect(reminderMissing(0, 0, 4)).toBeNull();
  });

  it("two reminders are about the same pieces when one's orders hold the other's", () => {
    const a = { bom: "X", item: "TN", mo: null };
    expect(remindersOverlap(a, { bom: "X", item: "TN", mo: null })).toBe(true);
    expect(remindersOverlap(a, { bom: "X", item: "TN", mo: "MO1" })).toBe(true);
    expect(remindersOverlap({ ...a, mo: "MO1" }, { bom: "X", item: "TN", mo: "MO1" })).toBe(true);
    expect(remindersOverlap({ ...a, mo: "MO1" }, { bom: "X", item: "TN", mo: "MO2" })).toBe(false);
    expect(remindersOverlap(a, { bom: "X", item: "TC", mo: null })).toBe(false);
    expect(remindersOverlap(a, { bom: "Y", item: "TN", mo: null })).toBe(false);
  });

  it("asks for whole pieces, no more than the department has left to record", () => {
    expect(reminderQtyError(3, 5, "Fabrication")).toBeNull();
    expect(reminderQtyError(5, 5, "Fabrication")).toBeNull();
    expect(reminderQtyError(0, 5, "Fabrication")).toMatch(/whole number/);
    expect(reminderQtyError(-2, 5, "Fabrication")).toMatch(/whole number/);
    expect(reminderQtyError(1.5, 5, "Fabrication")).toMatch(/whole number/);
    expect(reminderQtyError(Number.NaN, 5, "Fabrication")).toMatch(/whole number/);
    expect(reminderQtyError(6, 5, "Fabrication")).toBe("Fabrication has only 5 left to record on it — a reminder cannot ask for 6.");
    expect(reminderQtyError(1, 0, "Fabrication")).toMatch(/already recorded every piece/);
    // an order with no quantity has no ceiling
    expect(reminderQtyError(400, null, "Fabrication")).toBeNull();
    expect(reminderQtyError(100_001, null, "Fabrication")).toMatch(/At most/);
  });

  it("adds up what several orders have left — no ceiling once one has none", () => {
    expect(missingSum([4, 6])).toBe(10);
    expect(missingSum([])).toBe(0);
    expect(missingSum([4, null, 6])).toBeNull();
  });
});

describe("the choices a reminder is sent from", () => {
  const order = (mo: string, o: Record<string, unknown> = {}) => ({ mo, planQty: 10, status: "open", holdAt: null, kva: "1000", rating: "13.8/0.4", excludedItems: null, includedItems: null, ...o });
  const done = (rows: Record<string, number>) => new Map(Object.entries(rows));
  const itemOf = (o: ReturnType<typeof reminderTrOption>, item: string) => o?.items.find((i) => i.item === item);

  it("lists per component the orders the department has not fully recorded, with what is left", () => {
    const o = reminderTrOption("X", [order("MO1"), order("MO2", { planQty: 5 })], done({ "MO1|TN": 4, "MO2|TN": 5 }), "Welding", "Cut");
    expect(o?.key).toBe("X");
    expect(o?.description).toBe("1000 · 13.8/0.4");
    // MO2's tanks are all recorded: it leaves the tank's orders
    expect(itemOf(o, "TN")).toEqual({ item: "TN", label: "Tank", missing: 6, mos: [{ mo: "MO1", missing: 6 }] });
    expect(itemOf(o, "TC")?.missing).toBe(15);
    // 1000 kVA with one secondary voltage: no arrester bracket, no mono box
    expect(o?.items.map((i) => i.item)).toEqual(["CF", "TC", "TN", "CB"]);
  });

  it("leaves out what an order does not need, its outsourced share, and what is over its quantity", () => {
    const o = reminderTrOption("X", [order("MO1", { excludedItems: "CB", ospTN: 10, ospTC: 4 })], done({ "MO1|TC": 2, "MO1|CF": 99 }), "Welding", "Cut");
    // the cable box is N/A, the tanks are all bought out, the core frame is recorded past the order
    expect(o?.items.map((i) => i.item)).toEqual(["TC"]);
    expect(itemOf(o, "TC")?.missing).toBe(4); // 10 less 4 bought out less 2 recorded
  });

  it("an order made wholly outside does not lift the BOM's ceiling", () => {
    const o = reminderTrOption("X", [order("MO1", { ospTN: 10 }), order("MO2", { planQty: 5 })], done({ "MO2|TN": 3 }), "Welding", "Cut");
    expect(itemOf(o, "TN")).toEqual({ item: "TN", label: "Tank", missing: 2, mos: [{ mo: "MO2", missing: 2 }] });
  });

  it("an order with no quantity has no ceiling, and gives the BOM none", () => {
    const o = reminderTrOption("X", [order("MO1", { planQty: 0 }), order("MO2")], done({}), "Welding", "Cut");
    expect(itemOf(o, "TN")).toEqual({ item: "TN", label: "Tank", missing: null, mos: [{ mo: "MO1", missing: null }, { mo: "MO2", missing: 10 }] });
  });

  it("takes only the orders that take records: open, and not on hold", () => {
    expect(reminderTakesRecords({ status: "open", holdAt: null })).toBe(true);
    expect(reminderTakesRecords({ status: "closed", holdAt: null })).toBe(false);
    expect(reminderTakesRecords({ status: "open", holdAt: new Date() })).toBe(false);
    const orders = [order("MO1", { status: "closed" }), order("MO2", { holdAt: new Date() })];
    expect(reminderTrOption("X", orders, done({}), "Welding", "Cut")).toBeNull();
  });

  it("Painting holds no core frame for another department to record", () => {
    const o = reminderTrOption("X", [order("MO1")], done({}), "Painting", "ShotBlast");
    expect(o?.items.map((i) => i.item)).toEqual(["TC", "TN", "CB"]);
    expect(reminderTrOption("X", [order("MO1")], done({}), "ShotBlast", "Welding")?.items.map((i) => i.item)).toEqual(["CF", "TC", "TN", "CB"]);
  });

  it("is null once the department has recorded everything", () => {
    const all = done({ "MO1|CF": 10, "MO1|TC": 10, "MO1|TN": 10, "MO1|CB": 10 });
    expect(reminderTrOption("X", [order("MO1")], all, "Welding", "Cut")).toBeNull();
  });

  const state = (o: Record<string, number>) => ({ required: 6, punch: 0, bend: 0, paint: 0, delivered: 0, ...o });
  const panel = (o: Record<string, unknown> = {}) => ({ mo: "LV1", bom: "LSS-1", product: "LSS", customer: "SEC", status: "open", hold: { onHold: false }, state: state({ punch: 2 }), mbKind: null, parts: null, ...o });

  it("a panel order is one choice: the panel, with what the stage has left", () => {
    expect(reminderLvOption(panel(), "Punching")).toEqual({ key: "LV1", bom: "LSS-1", description: "LSS · SEC", items: [{ item: "PNL", label: "Panel", missing: 4, mos: [{ mo: "LV1", missing: 4 }] }] });
    expect(reminderLvOption(panel(), "Bending")?.items[0].missing).toBe(6);
    expect(reminderLvOption(panel({ state: state({ punch: 6 }) }), "Punching")).toBeNull();
    expect(reminderLvOption(panel({ status: "closed" }), "Punching")).toBeNull();
    expect(reminderLvOption(panel({ hold: { onHold: true } }), "Punching")).toBeNull();
  });

  it("an order made part by part offers each part still owed", () => {
    const parts = [
      { part: "BOX" as const, item: "MB-BOX", state: state({ punch: 6 }) },
      { part: "DOOR" as const, item: "MB-DOOR", state: state({ punch: 1 }) },
    ];
    const o = reminderLvOption(panel({ mbKind: "D", parts }), "Punching");
    expect(o?.items.map((i) => [i.item, i.missing])).toEqual([["MB-DOOR", 5]]);
  });

  const option = reminderTrOption("TX-1", [order("SF01/MO/1"), order("SF01/MO/2", { planQty: 5 })], done({ "SF01/MO/1|TN": 4 }), "Welding", "Cut")!;

  it("reads what is left on the order named, else over the item's orders", () => {
    const tank = option.items.find((i) => i.item === "TN")!;
    expect(reminderLeft(tank, null)).toBe(11);
    expect(reminderLeft(tank, "SF01/MO/1")).toBe(6);
    expect(reminderLeft(tank, "SF01/MO/2")).toBe(5);
    expect(reminderLeft(tank, "SF01/MO/9")).toBeUndefined();
  });

  it("finds the choice typed: its key in any case, or a BOM by one of its MOs", () => {
    expect(pickReminderOption([option], " tx-1 ", false)).toEqual({ option, mo: null });
    expect(pickReminderOption([option], "sf01/mo/2", false)).toEqual({ option, mo: "SF01/MO/2" });
    expect(pickReminderOption([option], "TX-9", false)).toBeNull();
    expect(pickReminderOption([option], "", false)).toBeNull();
    // the panels' choice is the order itself
    const lv = reminderLvOption(panel(), "Punching")!;
    expect(pickReminderOption([lv], "lv1", true)).toEqual({ option: lv, mo: "LV1" });
    expect(pickReminderOption([lv], "LSS-1", true)).toBeNull();
  });
});

describe("settling", () => {
  it("is settled once the department has recorded that many more", () => {
    const r = { qty: 3, baseDone: 4 };
    expect(reminderSettled(r, 4)).toBe(false);
    expect(reminderSettled(r, 6)).toBe(false);
    expect(reminderSettled(r, 7)).toBe(true);
    expect(reminderSettled(r, 12)).toBe(true);
    // a figure taken back since does not settle it
    expect(reminderSettled(r, 2)).toBe(false);
  });

  it("says how much of it was recorded since, never under none nor over all", () => {
    const r = { qty: 3, baseDone: 4 };
    expect(reminderProgress(r, 4)).toBe(0);
    expect(reminderProgress(r, 5)).toBe(1);
    expect(reminderProgress(r, 9)).toBe(3);
    expect(reminderProgress(r, 1)).toBe(0);
  });
});

describe("the words", () => {
  const r = { line: "TR" as const, fromDept: "Welding", toDept: "Cut", qty: 3, itemLabel: "Tank", bom: "TX-1000-A", mo: null };

  it("says what it is about, with the order when one is named", () => {
    expect(reminderWhat(r)).toBe("3 × Tank of TX-1000-A");
    expect(reminderWhat({ ...r, mo: "SF01/MO/1" })).toBe("3 × Tank of TX-1000-A (SF01/MO/1)");
  });

  it("heads the message with what to record and where", () => {
    expect(reminderTitle(r)).toBe("Record 3 × Tank of TX-1000-A at Fabrication");
    expect(reminderSentence(r)).toBe("Welding holds 3 × Tank of TX-1000-A that Fabrication has not recorded.");
  });

  it("says how a reminder ended", () => {
    const base = { line: "TR" as const, toDept: "Cut", closedByName: null, closeNote: "" };
    expect(reminderOutcome({ ...base, status: "open" })).toBe("Waiting on Fabrication");
    expect(reminderOutcome({ ...base, status: "recorded" })).toBe("Fabrication recorded it");
    expect(reminderOutcome({ ...base, status: "dismissed", closedByName: "Fadi", closeNote: "another BOM" })).toBe("Fadi dismissed it: another BOM");
    expect(reminderOutcome({ ...base, status: "cancelled", closedByName: "Walid" })).toBe("Taken back by Walid");
  });
});
