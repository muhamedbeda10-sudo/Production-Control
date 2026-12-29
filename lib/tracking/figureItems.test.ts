import { describe, expect, it } from "vitest";
import { countedRows, itemsOf, madeOf, papersFirst, type ItemRow } from "./figureItems";

const row = (item: string, code: string, mo: string, shift: string, pieces: number, recording: number | null): ItemRow => ({ item, code, line: "MB", mo, shift, pieces, recording });

describe("the rows behind a figure, by item (#1441)", () => {
  it("adds up each item by shift, the most first, whatever order the rows came in", () => {
    const got = itemsOf([row("CT meter box", "FG-C", "15", "Day", 37, 2), row("CT meter box", "FG-C", "15", "Night", 162, 1), row("Double meter box", "FG-D", "16", "Night", 106, 1), row("Double meter box", "FG-D", "16", "Day", 135, 1)]);
    expect(got.map((x) => [x.name, x.n, x.parts.map((p) => [p.shift, p.n, p.recording])])).toEqual([["Double meter box", 241, [["Day", 135, 1], ["Night", 106, 1]]], ["CT meter box", 199, [["Day", 37, 2], ["Night", 162, 1]]]]);
  });
  it("keeps the orders of one item apart, the pieces on no order among them", () => {
    expect(itemsOf([row("A", "F", "1", "Day", 5, 1), row("A", "F", "2", "Day", 9, 1), row("A", "F", "", "Night", 2, null)])[0]).toMatchObject({ n: 16, orders: [["2", 9], ["1", 5], ["", 2]], parts: [{ shift: "Day", n: 14, recording: 1 }, { shift: "Night", n: 2, recording: null }] });
  });
  it("opens the paper that gave the most, draws no empty part, and leaves no piece out for want of a shift", () => {
    expect(itemsOf([row("A", "F", "1", "day", 2, 7), row("A", "F", "1", "Day", 8, 9), row("A", "F", "1", "Night", 0, 7), row("A", "F", "1", "", 3, null)])[0].parts).toEqual([{ shift: "Day", n: 10, recording: 9 }, { shift: "", n: 3, recording: null }]);
  });
  it("two codes under one name are two lines", () => {
    expect(itemsOf([row("USS panel", "F1", "1", "Day", 1, 1), row("USS panel", "F2", "2", "Day", 1, 1)])).toHaveLength(2);
  });
  it("names both orders of a row whose pieces went on two, and gives neither the whole", () => {
    expect(itemsOf([{ ...row("A", "F", "1", "Day", 9, 1), also: ["2"] }])[0]).toMatchObject({ n: 9, orders: [["1", 9], ["2", 0]], shared: true });
    expect(itemsOf([row("A", "F", "1", "Day", 9, 1)])[0].shared).toBe(false);
  });
  it("shows the paper of a small first item before the many of a large one", () => {
    const items = itemsOf([row("A", "F", "1", "Day", 9, 5), row("A", "F", "1", "Day", 8, 6), row("B", "G", "2", "Day", 1, 7)]);
    expect(papersFirst(items, [["5", 9], ["6", 8], ["7", 1]], 2)).toEqual([5, 7]);
  });
});

describe("the rows a figure of pieces counts", () => {
  const rows = [{ part: "BODY", partsNo: "1", pieces: 721 }, { part: "BODY", partsNo: "8", pieces: 760 }];
  it("keeps the pressed box and leaves its bent brackets out", () => {
    expect(countedRows(rows, { pieces: 721, loose: [{ part: "Part 1" }] })).toEqual([rows[0]]);
  });
  it("keeps every row when the parts named do not add up to the figure", () => {
    expect(countedRows(rows, { pieces: 700, loose: [{ part: "Part 1" }] })).toEqual(rows);
    expect(countedRows(rows, { pieces: 721, loose: [] })).toEqual(rows);
  });
  it("keeps none where the figure counted nothing: the brackets are not its pieces", () => {
    expect(countedRows(rows, { pieces: 0, loose: [] })).toEqual([]);
  });
  it("reads a row with no Parts # by its component", () => {
    expect(countedRows([{ part: "HNG COV", partsNo: "", pieces: 5 }], { pieces: 5, loose: [{ part: "HNG COV" }] })).toHaveLength(1);
  });
});

describe("what a recorded row made (#1441)", () => {
  const boxes = [{ mo: "20293", bom: "PSC-1", fgCode: "FG-PSC", product: "PSS" }, { mo: "15715", bom: "CT-1", fgCode: "FG-CT", product: "CT MB 400" }];
  const ask = { line: "TR" as const, bom: "", fg: "", mo: "", placedMo: "" };
  it("takes the plan's line, not the one the paper reads as", () => {
    expect(madeOf(boxes, () => ({ line: "LV", bom: "PSC-1" }))({ ...ask, fg: "FG-PSC", placedMo: "20293" })).toEqual({ line: "LV", code: "PSC-1", item: "PSS panel" });
  });
  it("reads the product of its item when it is on no order, and keeps the code when no plan knows it", () => {
    expect(madeOf(boxes, (e) => ({ line: "MB", bom: e.fg }))({ ...ask, line: "MB", fg: "FG-CT" }).item).toBe("CT meter box");
    expect(madeOf(boxes, (e) => ({ line: "MB", bom: e.fg }))({ ...ask, line: "MB", fg: "FG-X" }).item).toBe("FG-X");
  });
});
