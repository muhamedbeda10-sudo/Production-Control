import { describe, expect, it } from "vitest";
import { deskLedgerRows, deskOrder, itemOfPart, productOfOrder, readDeskInput, spreadDesk, spreadText, type DeskMember } from "./productionDesk";

const m = (mo: string, room: number, o: Partial<DeskMember> = {}): DeskMember => ({ mo, room, planDue: null, due: null, fillIdx: 0, ...o });

describe("deskOrder", () => {
  it("puts the weekly plan's orders first, then the oldest due, then the fill order", () => {
    const order = deskOrder([
      m("late-due", 5, { due: 300, fillIdx: 0 }),
      m("no-due-b", 5, { fillIdx: 2 }),
      m("plan-2", 5, { planDue: 200, due: 50 }),
      m("early-due", 5, { due: 100, fillIdx: 3 }),
      m("plan-1", 5, { planDue: 100 }),
      m("no-due-a", 5, { fillIdx: 1 }),
    ]).map((x) => x.mo);
    expect(order).toEqual(["plan-1", "plan-2", "early-due", "late-due", "no-due-a", "no-due-b"]);
  });
});

describe("spreadDesk", () => {
  const members = [m("A", 3, { fillIdx: 0 }), m("B", 0, { fillIdx: 1 }), m("C", 4, { fillIdx: 2 })];
  it("fills each order's room in order with units, the rest ahead", () => {
    expect(spreadDesk(members, 9, "unit", null)).toEqual({ alloc: [{ mo: "A", qty: 3 }, { mo: "C", qty: 4 }], ahead: 2 });
    expect(spreadDesk(members, 2, "unit", null)).toEqual({ alloc: [{ mo: "A", qty: 2 }], ahead: 0 });
  });
  it("puts a part's pieces on the first order that still needs the stage", () => {
    expect(spreadDesk(members, 40, "pcs", null)).toEqual({ alloc: [{ mo: "A", qty: 40 }], ahead: 0 });
    expect(spreadDesk([m("A", 0)], 40, "sheet", null)).toEqual({ alloc: [], ahead: 40 });
  });
  it("gives everything to a named MO", () => {
    expect(spreadDesk(members, 10, "unit", "B")).toEqual({ alloc: [{ mo: "B", qty: 10 }], ahead: 0 });
  });
  it("is all ahead when the BOM has no open order", () => {
    expect(spreadDesk([], 5, "unit", null)).toEqual({ alloc: [], ahead: 5 });
  });
  it("says where it went", () => {
    expect(spreadText({ alloc: [{ mo: "A", qty: 3 }], ahead: 2 })).toBe("A +3 · ahead 2");
    expect(spreadText({ alloc: [], ahead: 0 })).toBe("—");
  });
});

describe("itemOfPart / productOfOrder", () => {
  it("reads a transformer part's component from its code", () => {
    expect(itemOfPart("022 tank side wall", "TX")).toBe("TN");
    expect(itemOfPart("FB-051-14003E11M11", "TX")).toBe("TC");
    expect(itemOfPart("side wall", "TX")).toBe("PART");
    expect(itemOfPart(null, "TX")).toBe("UNIT");
    expect(itemOfPart("door", "SMB")).toBe("SMB");
  });
  it("names an order's product", () => {
    expect(productOfOrder({ line: "TR" })).toBe("TX");
    expect(productOfOrder({ line: "LV", product: "USS" })).toBe("USS");
    expect(productOfOrder({ line: "LV", product: "Meter box", family: "MB", mbKind: "D" })).toBe("DMB");
    expect(productOfOrder({ line: "LV", product: null, family: "MB" })).toBe("SMB");
  });
});

describe("readDeskInput", () => {
  const ok = { date: "2026-12-05", shift: "S9", stage: "Cut", product: "TX", machine: "BOD1", bom: "14002e13m13", part: "022 side", qty: "8", unit: "pcs" };
  it("reads a good line", () => {
    const r = readDeskInput(ok);
    expect(typeof r).toBe("object");
    expect(r).toMatchObject({ bom: "14002E13M13", qty: 8, shift: "S9", mo: null, runH: null });
  });
  it("refuses what cannot be recorded", () => {
    expect(readDeskInput({ ...ok, shift: "" })).toMatch(/shift/i);
    expect(readDeskInput({ ...ok, qty: "0" })).toMatch(/quantity/);
    expect(readDeskInput({ ...ok, qty: "2.5" })).toMatch(/quantity/);
    expect(readDeskInput({ ...ok, part: "" })).toMatch(/part/);
    expect(readDeskInput({ ...ok, stage: "ShotBlast", product: "SMB" })).toMatch(/Shot blast/);
    expect(readDeskInput({ ...ok, downH: "2" })).toMatch(/why/);
    expect(readDeskInput({ ...ok, runH: "30" })).toMatch(/0 to 24/);
  });
});

describe("deskLedgerRows", () => {
  const tx = { line: "TR", kva: "1000", rating: "13.8/0.4" };
  it("puts a transformer's bent units on Fabrication, one row per component it has", () => {
    expect(deskLedgerRows("Bend", tx)).toEqual(["CF", "TC", "TN", "CB"].map((item) => ({ dept: "Cut", item })));
    expect(deskLedgerRows("Cut", tx)).toEqual([]);
  });
  it("never paints the core, and adds AR where the rating takes it", () => {
    expect(deskLedgerRows("Paint", tx).map((r) => r.item)).toEqual(["TC", "TN", "CB"]);
    expect(deskLedgerRows("Weld", { line: "TR", kva: "200", rating: "13.8/0.4" }).map((r) => r.item)).toContain("AR");
  });
  it("puts an LV order's units on its panel, punching for cutting, nothing for welding", () => {
    expect(deskLedgerRows("Cut", { line: "LV" })).toEqual([{ dept: "Punching", item: "PNL" }]);
    expect(deskLedgerRows("Weld", { line: "LV" })).toEqual([]);
    expect(deskLedgerRows("Delivered", { line: "LV" })).toEqual([{ dept: "Delivered", item: "PNL" }]);
  });
});
