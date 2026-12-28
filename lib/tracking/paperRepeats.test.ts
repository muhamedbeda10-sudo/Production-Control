import { describe, expect, it } from "vitest";
import { repeatsOf, repeatSaid, type WorkRow } from "./paperRepeats";

const row = (x: Partial<WorkRow>): WorkRow => ({ day: "2026-12-26", shift: "Day", stage: "Welding", machine: "", part: "BODY", partsNo: "", qty: 10, mo: "", bom: "", fg: "", where: "a sheet", ...x });
const held = (rows: WorkRow[], others: WorkRow[]) => repeatsOf(rows, others).map((r) => !!r);

describe("the same production on another paper (#1419)", () => {
  // the shapes of real papers, with figures made up
  it("knows a department's sheet in the day's final report, whatever the step is called", () => {
    const report = [row({ part: "BODY", qty: 141, fg: "FG-A" }), row({ part: "HNG", qty: 505 })];
    const sheet = [row({ stage: "Grinding", qty: 141 }), row({ stage: "Stud Welding", qty: 141 }), row({ stage: "Spot Welding", part: "HNG", qty: 505 }), row({ part: "HNG", qty: 505, machine: "B5-22" })];
    expect(held(sheet, report)).toEqual([true, false, false, true]);
  });
  it("leaves another shift, day, quantity, machine, part number or model alone", () => {
    const was = [row({ machine: "Bodor 1 (B4-09)", partsNo: "1-3", bom: "11001E1M1", mo: "PF01/MO/1", fg: "FG-A" })];
    const same = { machine: "B4-09", partsNo: "2", bom: "11001e1m1" };
    expect(held([row(same)], was)).toEqual([true]);
    for (const other of [{ shift: "Night" }, { day: "2026-12-25" }, { qty: 11 }, { machine: "Bodor 2 (B4-10)" }, { partsNo: "4" }, { bom: "11001E1M2" }, { stage: "Painting" }, { part: "Case" }]) expect(held([row({ ...same, ...other })], was), JSON.stringify(other)).toEqual([false]);
  });
  it("compares the FG only where nothing nearer stands on both", () => {
    expect(held([row({ fg: "FG-B" })], [row({ fg: "FG-A" })])).toEqual([false]);
    expect(held([row({ fg: "FG-B", bom: "X" })], [row({ fg: "FG-A", bom: "X" })])).toEqual([true]);
  });
  it("lets one recorded row answer for one row, the fuller match first", () => {
    const was = [row({ bom: "X", where: "P1" })];
    expect(held([row({}), row({ bom: "X" })], was)).toEqual([false, true]);
    expect(held([row({ bom: "X" }), row({ bom: "X" })], was)).toEqual([true, false]);
  });
  it("meets a total by its lines, and lines by their total", () => {
    const lines = [row({ qty: 40, machine: "B5-22" }), row({ qty: 60, machine: "B5-23" })];
    expect(held([row({ qty: 100 })], lines)).toEqual([true]);
    expect(held([row({ qty: 90 })], lines)).toEqual([false]);
    expect(held([...lines, row({ qty: 5, part: "Case" })], [row({ qty: 100 })])).toEqual([true, true, false]);
  });
  it("needs the part: a row that names none is compared with nothing", () => expect(held([row({ part: "" })], [row({ part: "" })])).toEqual([false]));
  it("says beside what it is held", () => expect(repeatSaid([row({ where: "Final report" }), row({ where: "Final report" })])).toBe("Recorded already: Final report"));
});
