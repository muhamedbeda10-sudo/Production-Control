import { describe, expect, it } from "vitest";
import type { Cell } from "./engine";
import { LIST_MAX, MAX_ROWS, MTR_HEADER, MtrSyncRefused, mtrFromBody, mtrFromSheet, mtrKeyOf, mtrPlan, mtrRefusal, type MtrRead } from "./mtrSync";

// The hourly MTR sync's pure part: the MTR sheet's rows → the engine's 'mtr' rows (the planning sheet's reading), the
// guards before anything is written, and the row key: what a run inserts, updates in place or finds missing.

// the MTR sheet's row 2 as the Sheets API gives it (a trailing space in 'Month ', K and L after the engine's ten)
const HEAD = ["Date", "Month ", "SOI#", "MSN#", "Product Name", "Product CODE", "MTR#", "MTR QTY", "MTR Status", "MO Number", " MO Status", "PP File Status"];
const ROW = [45964, "Nov Plan 2025", "S00908-1", "14005E13M11", "Cable BOX", "FB-024-09998S11", "SF01/INT/00248", 12, "Done", "", "Done"];
const ROW_SHOWN = ["03-11-2025", "Nov Plan 2025", "S00908-1", "14005E13M11", "Cable BOX", "FB-024-09998S11", "SF01/INT/00248", "12", "Done", "", "Done"];
const STORED = [45964, "Nov Plan 2025", "S00908-1", "14005E13M11", "Cable BOX", "FB-024-09998S11", "SF01/INT/00248", 12, "Done", ""];

const read = (rows: Cell[][], header: string[] = [...MTR_HEADER]): MtrRead => ({ header, rows });
/** An MTR line: `mtr` its MTR#, the rest one project's tank. */
const line = (day: number | string, qty: number | string = 5, mtr = "SF01/INT/01690", product = "Tank"): Cell[] =>
  [day, "Dec Plan 2026", "S01408-1", "12006E18M15", product, "FB-022", mtr, qty, "Ready", ""];
const held = (rows: Cell[][], from = 0) => rows.map((cells, i) => ({ rowNo: from + i, cells }));

describe("the MTR sheet read by the app", () => {
  it("gives each row as the planning sheet's reading did: ten cells, the date a whole serial, the rest as held", () => {
    const r = mtrFromSheet([HEAD, ROW, [45964.75, "x", "", "", "", "", "", 3]], [HEAD, ROW_SHOWN, ["03-11-2025 18:00", "x", "", "", "", "", "", "3"]]);
    expect(r.header.slice(0, 10)).toEqual(HEAD.slice(0, 10));
    expect(r.rows[0]).toEqual(STORED);
    expect(r.rows[1]).toEqual([45964, "x", "", "", "", "", "", 3, "", ""]);
  });

  it("keeps a date typed as text as text, and a number shown as a number unrounded", () => {
    const r = mtrFromSheet([HEAD, ["17-11-2025", "", "", "", 120, "", "", 2.5]], [HEAD, ["17-11-2025", "", "", "", "120", "", "", "2.5"]]);
    expect(r.rows[0][0]).toBe("17-11-2025");
    expect(r.rows[0][4]).toBe(120);
    expect(r.rows[0][7]).toBe(2.5);
  });

  it("leaves the empty rows out, between MTRs and after the last", () => {
    const r = mtrFromSheet([HEAD, ROW, [], ROW, [], ["", ""]], [HEAD, ROW_SHOWN, [], ROW_SHOWN, [], ["", ""]]);
    expect(r.rows).toEqual([STORED, STORED]);
  });
});

describe("the rows n8n sends", () => {
  it("give the same rows as the app's own reading of the same sheet", () => {
    const sheet = mtrFromSheet([HEAD, ROW, ["17-11-2025", "", "", "", 120, "", "", "8+2"], [45965.5]], [HEAD, ROW_SHOWN, ["17-11-2025", "", "", "", "120", "", "", "8+2"], ["04-11-2025 12:00"]]);
    const body = mtrFromBody({ rows: [HEAD, ROW, ["17-11-2025", "", "", "", 120, "", "", "8+2"], [45965.5]] });
    expect(body).toEqual(sheet);
  });

  it("take null and missing cells as empty", () => {
    expect(mtrFromBody({ rows: [HEAD, [45964, null, "S1"]] }).rows[0]).toEqual([45964, "", "S1", "", "", "", "", "", "", ""]);
  });

  it("are refused when the body is not rows of cells", () => {
    for (const body of [null, {}, { rows: "x" }, { rows: [HEAD, "x"] }, { rows: [HEAD, [{ a: 1 }]] }, { rows: [HEAD, [Number.NaN]] }]) {
      expect(() => mtrFromBody(body)).toThrow(MtrSyncRefused);
    }
    expect(() => mtrFromBody({ rows: 1 })).toThrow(expect.objectContaining({ status: 400, reason: "bad-body" }));
  });

  it("are refused past the row cap before they are read", () => {
    expect(() => mtrFromBody({ rows: Array(MAX_ROWS + 2).fill([]) })).toThrow(expect.objectContaining({ reason: "too-many" }));
  });
});

describe("the guards before anything is written", () => {
  const rows = Array.from({ length: 100 }, (_, i) => line(46000 + i));
  const why = (r: MtrRead, stored: number) => mtrRefusal(r, stored)?.reason ?? null;

  it("let a full sheet through", () => {
    expect(mtrRefusal(read(rows), 100)).toBeNull();
    expect(mtrRefusal(read(rows, HEAD), 100)).toBeNull(); // trimmed ('Month '); K and L not checked
    expect(mtrRefusal(read(rows), 0)).toBeNull(); // nothing stored yet
  });

  it("refuse no rows at all", () => {
    expect(mtrRefusal(read([]), 0)).toEqual({ reason: "empty", message: expect.stringMatching(/no rows/) });
  });

  it("refuse fewer rows than 98% of the stored ones", () => {
    expect(why(read(rows.slice(0, 98)), 100)).toBeNull();
    expect(mtrRefusal(read(rows.slice(0, 97)), 100)).toEqual({ reason: "below-98pct", message: expect.stringMatching(/97 rows, fewer than 98% of the 100 stored/) });
    const big = Array.from({ length: 9800 }, (_, i) => line(46000 + (i % 300), 1, `M-${i}`));
    expect(why(read(big), 10_000)).toBeNull(); // exactly 98%
    expect(why(read(big.slice(1)), 10_000)).toBe("below-98pct");
  });

  it("refuse a header that changed in a column read: moved, renamed, or the title row", () => {
    const moved = [...MTR_HEADER];
    [moved[6], moved[7]] = [moved[7], moved[6]];
    expect(mtrRefusal(read(rows, moved), 100)?.message).toMatch(/column G: 'MTR QTY', expected 'MTR#'/);
    expect(why(read(rows, MTR_HEADER.map((h) => (h === "MTR#" ? "MTR #" : h))), 100)).toBe("header");
    expect(why(read(rows, MTR_HEADER.map((h) => h.toUpperCase())), 100)).toBe("header"); // exact, case too
    expect(why(read(rows, ["Material Transfer From SF01-PF01 (MTR's)"]), 100)).toBe("header");
    expect(why(read(rows, []), 100)).toBe("header");
    // B (Month) and I (Status) are kept, not read: a new name there stops nothing
    expect(why(read(rows, MTR_HEADER.map((h, j) => (j === 1 || j === 8 ? "x" : h))), 100)).toBeNull();
  });

  it("refuse dates sent as text (formatted values): the engine counts a supply only on a date serial", () => {
    const shown = rows.map((r, i) => [`${(i % 28) + 1}-11-2025`, ...r.slice(1)]);
    expect(why(read(shown), 100)).toBe("dates-as-text");
    // a few text dates among serials, as the MTR sheet has, are taken as they are
    expect(why(read([...shown.slice(0, 10), ...rows.slice(10)]), 100)).toBeNull();
  });
});

describe("the row key", () => {
  it("is MTR#, SOI#, MSN#, product name and code, trimmed; date, quantity, status and MO left out", () => {
    const k = "SF01/INT/01690 | S01408-1 | 12006E18M15 | Tank | FB-022";
    expect(mtrKeyOf(line(46364))).toBe(k);
    expect(mtrKeyOf(line(46365, 8, " SF01/INT/01690 "))).toBe(k);
    expect(mtrKeyOf(line(46364, 5, "SF01/INT/01691"))).not.toBe(k);
  });

  it("numbers the rows of one key #1, #2, … in rowNo order, a new one after them", () => {
    const k = "SF01/INT/01690 | S01408-1 | 12006E18M15 | Tank | FB-022";
    const p = mtrPlan(held([line(46364), line(46365, 8), line(46366, 1)]), [line(46364), line(46365, 8), line(46367, 2), line(46368, 4)]);
    expect(p.details.changed).toEqual([{ rowNo: 2, key: `${k} #3`, cols: ["A", "H"] }]);
    expect(p.details.added).toEqual([`${k} #4`]);
  });
});

describe("what a run does to the stored rows", () => {
  const a = line(46364, 5, "M-1"), b = line(46364, 5, "M-2"), c = line(46365, 3, "M-3");

  it("nothing, when the sheet has the same rows", () => {
    const p = mtrPlan(held([a, b, a]), [a, b, a]);
    expect(p).toMatchObject({ counts: { read: 3, stored: 3, added: 0, changed: 0, missing: 0 }, update: [], insert: [] });
  });

  it("inserts a new key, in sheet order, wherever it is in the sheet", () => {
    const p = mtrPlan(held([a, b]), [c, a, b, line(46366, 1, "M-4")]);
    expect(p.insert).toEqual([c, line(46366, 1, "M-4")]);
    expect(p.counts).toMatchObject({ added: 2, changed: 0, missing: 0 });
    expect(p.details.added).toEqual(["M-3 | S01408-1 | 12006E18M15 | Tank | FB-022 #1", "M-4 | S01408-1 | 12006E18M15 | Tank | FB-022 #1"]);
  });

  it("updates a corrected quantity, date, status or MO in place, its row number kept", () => {
    const a2 = [...a];
    a2[7] = 9;
    a2[0] = "17-12-2026";
    const p = mtrPlan(held([a, b], 40), [a2, b]);
    expect(p.update).toEqual([{ rowNo: 40, cells: a2 }]);
    expect(p.insert).toEqual([]);
    expect(p.details.changed).toEqual([{ rowNo: 40, key: "M-1 | S01408-1 | 12006E18M15 | Tank | FB-022 #1", cols: ["A", "H"] }]);
  });

  it("keeps a key the sheet no longer has, and counts and lists it as missing", () => {
    const p = mtrPlan(held([a, b, c]), [a, c]);
    expect(p.update).toEqual([]);
    expect(p.insert).toEqual([]);
    expect(p.counts).toMatchObject({ read: 2, stored: 3, missing: 1 });
    expect(p.details.missing).toEqual([{ rowNo: 1, key: "M-2 | S01408-1 | 12006E18M15 | Tank | FB-022 #1" }]);
  });

  it("never folds true duplicates into one, nor doubles them", () => {
    expect(mtrPlan(held([a]), [a, a, a]).insert).toEqual([a, a]); // two more of the same line
    expect(mtrPlan(held([a, a, a]), [a, a, a]).counts).toMatchObject({ added: 0, changed: 0, missing: 0 });
    expect(mtrPlan(held([a, a, a]), [a, a]).counts).toMatchObject({ added: 0, missing: 1 }); // one gone: kept, counted
  });

  it("a split quantity (the same MTR line twice): the second is a new row, the first updated", () => {
    const seven = line(46364, 7, "M-1"), three = line(46364, 3, "M-1");
    const p = mtrPlan(held([line(46364, 10, "M-1")]), [seven, three]);
    expect(p.update).toEqual([{ rowNo: 0, cells: seven }]);
    expect(p.insert).toEqual([three]);
  });

  it("tells a number from the same text in a cell, but not in the key", () => {
    const p = mtrPlan(held([line(46364, 5)]), [line(46364, "5")]);
    expect(p.counts).toMatchObject({ added: 0, changed: 1 });
  });

  it("counts the rows whose date is text (the engine leaves them out) and lists at most LIST_MAX keys of each kind", () => {
    const many = Array.from({ length: LIST_MAX + 5 }, (_, i) => line(46364, 1, `N-${i}`));
    const p = mtrPlan([], [...many, line("17-11-2025", 1, "T-1"), line(" ", 1, "T-2")]);
    expect(p.counts).toMatchObject({ added: LIST_MAX + 7, textDates: 2 });
    expect(p.details.added).toHaveLength(LIST_MAX);
  });

  it("leaves empty stored rows out of the comparison (not missing)", () => {
    expect(mtrPlan(held([a, Array(10).fill("")]), [a]).counts).toMatchObject({ stored: 1, missing: 0 });
  });

  // Beda's review 10-12: by place alone, a row gone from among others of its key shifted the rest onto the wrong rows
  it("lists the very row the sheet lost as missing, the other rows of its key untouched", () => {
    const d1 = line(46364, 7, "M-1"), d2 = line(46365, 3, "M-1"), d3 = line(46366, 2, "M-1");
    const p = mtrPlan(held([d1, d2, d3], 10), [d2, d3]);
    expect(p.update).toEqual([]);
    expect(p.insert).toEqual([]);
    expect(p.details.missing).toEqual([{ rowNo: 10, key: "M-1 | S01408-1 | 12006E18M15 | Tank | FB-022 #1" }]);
  });

  it("takes a row put in among others of its key as one new row, nothing else changed", () => {
    const d1 = line(46364, 7, "M-1"), d2 = line(46365, 3, "M-1"), mid = line(46364, 5, "M-1");
    const p = mtrPlan(held([d1, d2]), [d1, mid, d2]);
    expect(p.counts).toMatchObject({ added: 1, changed: 0, missing: 0 });
    expect(p.insert).toEqual([mid]);
  });

  it("a correction among others of its key updates that row, wherever it sits", () => {
    const d1 = line(46364, 7, "M-1"), d2 = line(46365, 3, "M-1"), d3 = line(46366, 2, "M-1"), d2b = line(46365, 4, "M-1");
    const p = mtrPlan(held([d1, d2, d3], 10), [d1, d2b, d3]);
    expect(p.update).toEqual([{ rowNo: 11, cells: d2b }]);
    expect(p.counts).toMatchObject({ added: 0, changed: 1, missing: 0 });
  });
});
