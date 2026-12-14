import { describe, expect, it } from "vitest";
import { machineTotals, carryPieces, completeUnits, creditedUnits, donePcs, leftoverParts, leftoverPieces, lineState, orderKey, planDayISO, planLines, planMachineCode, sheetLabel, unitKey } from "./cutPlan";

describe("plan days", () => {
  const near = new Date(Date.UTC(2026, 11, 3));
  it("reads the day the plan names, in the year nearest the import", () => {
    expect(planDayISO("07-Dec Mon", near)).toBe("2026-12-07");
    expect(planDayISO("02-Jan Sat", near)).toBe("2027-01-02");
    expect(planDayISO("28-Nov Sat", near)).toBe("2026-11-28");
  });
  it("refuses what is not a day", () => {
    expect(planDayISO("Total", near)).toBeNull();
    expect(planDayISO("31-Feb Mon", near)).toBeNull();
    expect(planDayISO("", near)).toBeNull();
  });
});

describe("plan lines", () => {
  const near = new Date(Date.UTC(2026, 11, 3));
  it("takes sheet parts, profiles and fins, each on its day and machine", () => {
    const { lines, skipped } = planLines({
      path: "90_Plans/x/Cutting_Plan_TX_a.xlsx", name: "a", days: ["07-Dec Mon"],
      bodor: [
        { Day: "07-Dec Mon", Machine: "bod1", Material: "ST37", "Thk (mm)": 3, "Sheet size": "1500 x 3000", "Model (BOM)": "12007E17M15", MO: "MO/1", Assy: "tn", Part: "022-01", "Part size (mm)": "900 x 400", Units: 10, "Qty (pcs)": 20, Sheets: 2.5, Note: "" },
        { Day: "Total", Machine: "BOD1", Part: "x", "Qty (pcs)": 3 },
        { Day: "07-Dec Mon", Machine: "BOD1", Part: "022-02", "Qty (pcs)": 0 },
      ],
      profiles: [{ Day: "07-Dec Mon", Machine: "HEG", "Model (BOM)": "M", MO: "MO/1", Assy: "TN", Part: "frame", Size: "L50", Units: 10, "Qty (pcs)": 40 }],
      fins: [{ Day: "08-Dec Tue", Machine: "FIN", "Model (BOM)": "M", MO: "MO/1", Assy: "CF", Part: "fin", Size: "1.2", Units: 10, Panels: 60 }],
    }, near);
    expect(skipped).toBe(2);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ day: "2026-12-07", kind: "sheet", planMachine: "BOD1", item: "TN", qtyPcs: 20, sheets: 2.5, thkMm: 3 });
    expect(lines[1]).toMatchObject({ kind: "profile", planMachine: "HEG", qtyPcs: 40, sheets: null, partSize: "L50" });
    expect(lines[2]).toMatchObject({ kind: "fin", day: "2026-12-08", qtyPcs: 60 });
    expect(sheetLabel(lines[0])).toBe("3 mm · ST37 · 1500 x 3000");
  });

  // ADR 0071 (#463): Planning takes the pieces cut already off a row; the line keeps the unit's whole count
  it("keeps the pieces Planning took off a row on its line, as pieces cut already", () => {
    const { lines } = planLines({
      path: "p", name: "p", days: ["07-Dec Mon"],
      bodor: [
        { Day: "07-Dec Mon", Machine: "BOD1", "Model (BOM)": "M", MO: "MO/1", Assy: "TN", Part: "a", Units: 30, "Qty (pcs)": 117, Sheets: 2, "Cut already (pcs)": 3 },
        { Day: "07-Dec Mon", Machine: "BOD1", "Model (BOM)": "M", MO: "MO/1", Assy: "TN", Part: "b", Units: 30, "Qty (pcs)": 30 },
      ],
      profiles: [{ Day: "07-Dec Mon", Machine: "HEG", "Model (BOM)": "M", MO: "MO/1", Assy: "TN", Part: "frame", Units: 30, "Qty (pcs)": 58, "Cut already (pcs)": 2 }],
      fins: [{ Day: "07-Dec Mon", Machine: "FIN", "Model (BOM)": "M", MO: "MO/1", Assy: "CF", Part: "fin", Units: 30, Panels: 60, "Cut already (pcs)": 9 }],
    }, near);
    expect(lines.map((l) => [l.part, l.qtyPcs, l.cutAlready])).toEqual([["a", 120, 3], ["b", 30, 0], ["frame", 60, 2], ["fin", 60, 0]]);
  });

  // a row cut already in full is in no sheet of the plan: without its line the part would be planned for fewer units
  // than the item, and a replaced plan's leftover would be spread on the part's other lines
  it("keeps a row cut already in full as a line done from the start", () => {
    const row = { "Model (BOM)": "M", MO: "MO/1", Assy: "TN", Part: "x", Units: 5 };
    const { lines, skipped } = planLines({
      path: "p", name: "p", days: ["07-Dec Mon", "08-Dec Tue"],
      bodor: [{ ...row, Day: "08-Dec Tue", Machine: "Bodor 1", "Qty (pcs)": 8, Sheets: 1, "Cut already (pcs)": 2 }],
      cut_in_full: [
        { ...row, kind: "sheet", Day: "07-Dec Mon", Machine: "Bodor 2", Material: "MS HR", "Thk (mm)": 3, "Sheet size": "1220 x 2440", "Qty (pcs)": 0, Sheets: 0, "Cut already (pcs)": 10 },
        { ...row, kind: "profile", Day: "07-Dec Mon", Machine: "Saw", Part: "rod", Size: "8 x 560", "Qty (pcs)": 0, "Cut already (pcs)": 5 },
      ],
    }, near);
    expect(skipped).toBe(0);
    expect(lines.map((l) => [l.day, l.kind, l.planMachine, l.part, l.units, l.qtyPcs, l.cutAlready, l.sheets])).toEqual([
      ["2026-12-08", "sheet", "BOD1", "x", 5, 10, 2, 1],
      ["2026-12-07", "sheet", "BOD2", "x", 5, 10, 10, 0],
      ["2026-12-07", "profile", "SAW", "rod", 5, 5, 5, null],
    ]);
    // 12 of x left by the plan it replaces: all of them are the pieces Planning took off, none spread on the open line
    const sheet = lines.filter((l) => l.part === "x");
    expect(carryPieces(sheet, new Map([["MO/1|TN|x", 12]]))).toEqual({ carried: [2, 10], ahead: 0 });
    // x is planned for the item's 10 units, so its last 8 pieces complete them
    const cut = sheet.map((l, i) => ({ ...l, cutPcs: i === 0 ? 8 : 0, carriedPcs: l.cutAlready }));
    expect(completeUnits(cut).get("MO/1|TN")).toMatchObject({ planned: 10, complete: 10 });
  });
});

describe("plan machine code (audit C1)", () => {
  it("reads the machine names the planner writes as the library's codes", () => {
    expect(planMachineCode("Bodor 1")).toBe("BOD1");
    expect(planMachineCode("BODOR 2")).toBe("BOD2");
    expect(planMachineCode("Hegstar")).toBe("HEG");
    expect(planMachineCode("Fin machine")).toBe("FIN");
    expect(planMachineCode("Saw")).toBe("SAW");
    expect(planMachineCode(" bod1 ")).toBe("BOD1");
    expect(planMachineCode("GF")).toBe("GF");
    expect(planMachineCode("")).toBe("");
  });
  it("puts a real plan's rows on the coded machine", () => {
    const { lines } = planLines({
      path: "p", name: "p", days: ["07-Dec Mon"],
      bodor: [{ Day: "07-Dec Mon", Machine: "Bodor 2", Part: "022-01", "Qty (pcs)": 4 }],
      profiles: [{ Day: "07-Dec Mon", Machine: "Hegstar", Part: "frame", "Qty (pcs)": 2 }],
      fins: [{ Day: "07-Dec Mon", Machine: "Fin machine", Part: "fin", Panels: 6 }],
    }, new Date(Date.UTC(2026, 11, 3)));
    expect(lines.map((l) => l.planMachine)).toEqual(["BOD2", "HEG", "FIN"]);
  });
});

describe("progress", () => {
  it("names a line done, part-cut or open", () => {
    expect(lineState(10, 10)).toBe("done");
    expect(lineState(10, 12)).toBe("done");
    expect(lineState(10, 3)).toBe("part");
    expect(lineState(10, 0)).toBe("open");
  });

  it("counts an item's complete units by its scarcest part, over the plan's days", () => {
    const base = { model: "M", mo: "MO/1", item: "TN" };
    const u = completeUnits([
      { ...base, part: "a", units: 5, qtyPcs: 10, cutPcs: 10 }, // day 1: 2 a's a unit
      { ...base, part: "a", units: 5, qtyPcs: 10, cutPcs: 4 }, // day 2
      { ...base, part: "b", units: 10, qtyPcs: 10, cutPcs: 7 },
      { ...base, item: "TC", part: "c", units: 10, qtyPcs: 10, cutPcs: 10 },
    ]);
    expect(u.get("MO/1|TN")).toEqual({ model: "M", mo: "MO/1", item: "TN", planned: 10, complete: 7 });
    expect(u.get("MO/1|TC")?.complete).toBe(10);
  });
});

describe("carry from a replaced plan", () => {
  const base = { model: "M", mo: "MO/1", item: "TN" };

  it("counts carried pieces toward an item's complete units", () => {
    const u = completeUnits([
      { ...base, part: "a", units: 5, qtyPcs: 10, cutPcs: 4, carriedPcs: 6 },
      { ...base, part: "b", units: 5, qtyPcs: 5, cutPcs: 5 },
    ]);
    expect(u.get("MO/1|TN")?.complete).toBe(5);
    expect(donePcs({ cutPcs: 4, carriedPcs: 6 })).toBe(10);
  });

  it("leaves the pieces no complete unit took, part by part", () => {
    // 10 units planned: a = 2 a unit, b = 1 a unit; a fully cut, b 3 → 3 complete
    const left = leftoverPieces([
      { ...base, part: "a", units: 10, qtyPcs: 20, cutPcs: 20 },
      { ...base, part: "b", units: 10, qtyPcs: 10, cutPcs: 3 },
      { ...base, mo: "", part: "z", units: 0, qtyPcs: 4, cutPcs: 2 }, // no units: all of it left
    ]);
    expect(left.get("MO/1|TN|a")).toBe(14);
    expect(left.has("MO/1|TN|b")).toBe(false);
    expect(left.get("BOM:M|TN|z")).toBe(2);
  });

  it("with Planning's count, units finished after it leave their pieces too", () => {
    const lines = [
      { ...base, part: "a", units: 10, qtyPcs: 20, cutPcs: 20 },
      { ...base, part: "b", units: 10, qtyPcs: 10, cutPcs: 3 },
    ];
    // 3 complete, Planning counted 1: a leaves 20 - 2, b leaves 3 - 1
    const left = leftoverPieces(lines, creditedUnits([{ model: "M", mo: "MO/1", assy: "tn", cut_units: 1 }]));
    expect([left.get("MO/1|TN|a"), left.get("MO/1|TN|b")]).toEqual([18, 2]);
    // a row Planning does not have counts nothing
    expect(leftoverPieces(lines, new Map()).get("MO/1|TN|b")).toBe(3);
  });

  it("names the leftover pieces part by part for Planning, by the order key", () => {
    // 10 units: a = 2 a unit all cut, b = 1 a unit 3 cut → 3 complete, a leaves 14; a line with no MO is keyed by its BOM
    expect(leftoverParts([
      { ...base, part: "a", units: 10, qtyPcs: 20, cutPcs: 20 },
      { ...base, part: "b", units: 10, qtyPcs: 10, cutPcs: 3 },
      { ...base, mo: "-", item: "cf", part: "c", units: 4, qtyPcs: 4, cutPcs: 1, carriedPcs: 2 },
      { ...base, mo: "-", item: "cf", part: "d", units: 4, qtyPcs: 4, cutPcs: 0 },
    ])).toEqual([
      { order: "MO/1", assy: "TN", part: "a", pieces: 14 },
      { order: "BOM:M", assy: "CF", part: "c", pieces: 3 },
    ]);
    expect(leftoverParts([{ ...base, part: "a", units: 10, qtyPcs: 20, cutPcs: 20 }])).toEqual([]); // every unit complete
    // a fin line counts in the units (one panel of two cut: one unit complete) and names no pieces of its own
    expect(leftoverParts([
      { ...base, part: "a", units: 2, qtyPcs: 4, cutPcs: 4 },
      { ...base, kind: "fin", part: "fin panel", units: 2, qtyPcs: 4, cutPcs: 3 },
    ])).toEqual([{ order: "MO/1", assy: "TN", part: "a", pieces: 2 }]);
  });

  it("counts a part's pieces pulled ahead in a nested plan with the part", () => {
    // 2 units, a wall 4 a unit: 2 walls nested on an earlier day (a row of their own, no units), 6 on the day's row.
    // 5 walls cut (the 2 pulled first), b short: 1 unit complete takes 4 walls, 1 is left
    const lines = [
      { ...base, part: "wall", units: 2, qtyPcs: 6, cutPcs: 3 },
      { ...base, part: "wall - pull-ahead from 08-Dec Tue", units: 0, qtyPcs: 2, cutPcs: 2 },
      { ...base, part: "b", units: 2, qtyPcs: 2, cutPcs: 1 },
    ];
    expect(completeUnits(lines).get("MO/1|TN")?.complete).toBe(1);
    expect(leftoverParts(lines)).toEqual([{ order: "MO/1", assy: "TN", part: "wall", pieces: 1 }]);
  });

  it("counts a line's pieces cut already once: they come off the leftover before it is spread", () => {
    const lines = [
      { ...base, day: "2026-12-07", part: "a", qtyPcs: 10, cutAlready: 3 },
      { ...base, day: "2026-12-08", part: "a", qtyPcs: 6 },
      { ...base, day: "2026-12-07", part: "b", qtyPcs: 5, cutAlready: 2 },
    ];
    // the papers left 5 of a (3 of them Planning took off already): 2 more are carried; b's 2 came from a nesting's pull
    const { carried, ahead } = carryPieces(lines, new Map([["MO/1|TN|a", 5]]));
    expect(carried).toEqual([5, 0, 2]);
    expect(ahead).toBe(0);
    // more leftover than the first line holds goes on to the next day's line
    expect(carryPieces(lines, new Map([["MO/1|TN|a", 12]])).carried).toEqual([10, 2, 2]);
  });

  it("spreads leftover pieces earliest day first, none past a line, the rest ahead", () => {
    const lines = [
      { ...base, day: "2026-12-08", part: "a", qtyPcs: 6 },
      { ...base, day: "2026-12-07", part: "a", qtyPcs: 10 },
      { ...base, day: "2026-12-07", part: "b", qtyPcs: 5 },
      { ...base, day: "2026-12-07", mo: "MO/2", part: "a", qtyPcs: 5 },
    ];
    const { carried, ahead } = carryPieces(lines, new Map([["MO/1|TN|a", 14], ["MO/9|TN|a", 3]]));
    expect(carried).toEqual([4, 10, 0, 0]);
    expect(ahead).toBe(3);
    expect(carryPieces(lines, new Map([["MO/1|TN|a", 20]])).ahead).toBe(4);
  });
});

// #258: the planner writes "-" for a line with no MO. Keyed as an MO, every
// model's "-" lines shared one order, so one model's cuts were credited to
// another's. Blank and "-" both fall back to the line's BOM (the planner keys
// the same way, core/backlog.py _order_key).
describe("orderKey", () => {
  it("is the MO when the line has one", () => {
    expect(orderKey({ model: "M1", mo: " PF01/MO/12 " })).toBe("PF01/MO/12");
  });

  it("is the BOM for a blank or '-' MO, so two models never share an order", () => {
    expect(orderKey({ model: "M1", mo: "" })).toBe("BOM:M1");
    expect(orderKey({ model: "M1", mo: "-" })).toBe("BOM:M1");
    expect(orderKey({ model: "M2", mo: " - " })).toBe("BOM:M2");
    expect(unitKey({ model: "M1", mo: "-", item: "TC" })).not.toBe(unitKey({ model: "M2", mo: "-", item: "TC" }));
  });
});

it("counts carried pieces once and keeps overproduction on its own machine line", () => {
  expect(machineTotals([
    { machineId: 1, qtyPcs: 6, cutPcs: 9 },
    { machineId: 1, qtyPcs: 6, cutPcs: 1, carriedPcs: 2 },
    { machineId: null, qtyPcs: 2, cutPcs: 0 },
  ])).toEqual({ lines: 3, done: 1, part: 1, open: 1, planned: 14, cut: 9, remaining: 5, unmatched: 1 });
});
