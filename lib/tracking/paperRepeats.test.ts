import { describe, expect, it } from "vitest";
import { maybeSaid, meetRows, repeatSaid, type WorkRow } from "./paperRepeats";

const row = (x: Partial<WorkRow>): WorkRow => ({ day: "2026-12-26", shift: "Day", stage: "Welding", machine: "", part: "BODY", partsNo: "", qty: 10, mo: "", bom: "", fg: "", where: "a sheet", ...x });
const met = (rows: WorkRow[], others: WorkRow[]) => meetRows(others)(rows);
const held = (rows: WorkRow[], others: WorkRow[]) => met(rows, others).map((r) => !!r.same);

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
  it("adds up only lines of the same part numbers: a quantity is of each number a row names", () => {
    const at = (partsNo: string, qty: number) => row({ partsNo, qty });
    expect(held([at("1", 10), at("2", 20)], [at("1-2", 30)])).toEqual([false, false]);
    expect(held([at("1-3", 30)], ["1", "2", "3"].map((n) => at(n, 10)))).toEqual([false]);
    expect(held([row({ qty: 30 })], [at("1", 15), at("2", 15)])).toEqual([false]);
    expect(held([at("1-2", 30)], [at("1, 2", 10), at("1-2", 20)])).toEqual([true]);
  });
  it("knows a grouped row written line by line, and the lines written as one row", () => {
    const group = [row({ partsNo: "1-3" })], lines = ["1", "2", "3"].map((partsNo) => row({ partsNo }));
    expect(held(lines, group)).toEqual([true, true, true]);
    expect(held([...lines, row({ partsNo: "2" })], group)).toEqual([true, true, true, false]);
    expect(held(group, lines)).toEqual([true]);
  });
  it("marks what only may be the same: numbers that overlap, or a model here and an FG there", () => {
    const look = (a: Partial<WorkRow>, b: Partial<WorkRow>) => met([row(a)], [row(b)]).map((m) => [!!m.same, !!m.maybe])[0];
    expect(look({ partsNo: "2-5" }, { partsNo: "1-3" })).toEqual([false, true]);
    expect(look({ partsNo: "1-4" }, { partsNo: "1-3" })).toEqual([false, true]);
    expect(look({ bom: "X" }, { fg: "FG-A" })).toEqual([false, true]);
    expect(look({ bom: "X", fg: "FG-A" }, { fg: "FG-A" })).toEqual([true, false]);
    expect(look({ partsNo: "4" }, { partsNo: "1-3" })).toEqual([false, false]);
    expect(maybeSaid(row({ where: "Final report" }))).toBe("May be the same work as Final report");
  });
  it("lets one recorded row answer once for a paper asked about in turns, and again for the next paper", () => {
    const paper = () => { const meet = meetRows([row({})]); return () => meet([row({})]).map((m) => !!m.same)[0]; }, one = paper();
    expect([one(), one(), paper()()]).toEqual([true, false, true]);
  });
  it("marks a machine's row beside a total with no machine, and the total beside it", () => {
    const total = row({ qty: 100 }), one = row({ qty: 40, machine: "B5-22" });
    expect(met([one], [total])[0]).toMatchObject({ same: null, total: { qty: 100 } });
    expect(met([total], [one])[0]).toMatchObject({ same: null, total: { qty: 40 } });
    for (const x of [row({ qty: 40 }), row({ qty: 140, machine: "B5-22" }), row({ qty: 40, machine: "B5-22", shift: "Night" })]) expect(met([x], [total])[0].total).toBeNull();
    expect(met([one, row({ qty: 60, machine: "B5-23" })], [total]).map((m) => m.total)).toEqual([null, null]);
  });
  it("marks a figure with no part number beside lines that name theirs, and holds none of them", () => {
    const total = row({ qty: 30, machine: "B5-22" }), lines = [10, 20].map((qty) => row({ qty, partsNo: "1-2", machine: "B5-22" }));
    expect(met([total], lines)[0]).toMatchObject({ same: null, total: { qty: 10 } });
    expect(met(lines, [total]).map((m) => [m.same, !!m.total])).toEqual([[null, true], [null, true]]);
    expect(met([row({ qty: 40, partsNo: "1-2" })], [total])[0].total).toBeNull();
  });
  it("needs the part: a row that names none is compared with nothing", () => expect(held([row({ part: "" })], [row({ part: "" })])).toEqual([false]));
  it("says beside what it is held", () => expect(repeatSaid([row({ where: "Final report" }), row({ where: "Final report" })])).toBe("Recorded already: Final report"));
});
