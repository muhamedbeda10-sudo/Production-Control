import { describe, expect, it } from "vitest";
import { MAX_ROWS, MTR_HEADER, MtrSyncRefused, mtrDiff, mtrFromBody, mtrFromSheet, mtrRefusal, type MtrRead } from "./mtrSync";

// The daily MTR sync's pure part: the MTR sheet's rows → the engine's 'mtr' rows (the planning sheet's reading), the
// guards before anything is written, and the counts it answers.

// the MTR sheet's row 2 as the Sheets API gives it (a trailing space in 'Month ', K and L after the engine's ten)
const HEAD = ["Date", "Month ", "SOI#", "MSN#", "Product Name", "Product CODE", "MTR#", "MTR QTY", "MTR Status", "MO Number", " MO Status", "PP File Status"];
const ROW = [45964, "Nov Plan 2025", "S00908-1", "14005E13M11", "Cable BOX", "FB-024-09998S11", "SF01/INT/00248", 12, "Done", "", "Done"];
const ROW_SHOWN = ["03-11-2025", "Nov Plan 2025", "S00908-1", "14005E13M11", "Cable BOX", "FB-024-09998S11", "SF01/INT/00248", "12", "Done", "", "Done"];
const STORED = [45964, "Nov Plan 2025", "S00908-1", "14005E13M11", "Cable BOX", "FB-024-09998S11", "SF01/INT/00248", 12, "Done", ""];

const read = (rows: (string | number)[][], header: string[] = [...MTR_HEADER]): MtrRead => ({ header, rows });
const rowOn = (day: number, qty: number | string = 5) => [day, "Dec Plan 2026", "S01408-1", "12006E18M15", "Tank", "FB-022", "SF01/INT/01690", qty, "Ready", ""];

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

  it("keeps an empty row between MTRs and cuts the empty rows after the last", () => {
    const r = mtrFromSheet([HEAD, ROW, [], ROW, [], ["", ""]], [HEAD, ROW_SHOWN, [], ROW_SHOWN, [], ["", ""]]);
    expect(r.rows).toEqual([STORED, Array(10).fill(""), STORED]);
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
    expect(() => mtrFromBody({ rows: 1 })).toThrow(expect.objectContaining({ status: 400 }));
  });

  it("are refused past the row cap before they are read", () => {
    expect(() => mtrFromBody({ rows: Array(MAX_ROWS + 2).fill([]) })).toThrow(/more than/);
  });
});

describe("the guards before anything is written", () => {
  const rows = Array.from({ length: 100 }, (_, i) => rowOn(46000 + i));

  it("let a full sheet through", () => {
    expect(mtrRefusal(read(rows), 100)).toBeNull();
    expect(mtrRefusal(read(rows, HEAD), 100)).toBeNull(); // spacing and case aside, K and L not checked
    expect(mtrRefusal(read(rows), 0)).toBeNull(); // nothing stored yet
  });

  it("refuse no rows at all, or only empty ones", () => {
    expect(mtrRefusal(read([]), 0)).toMatch(/no rows/);
    expect(mtrRefusal(read([Array(10).fill("")]), 0)).toMatch(/no rows/);
  });

  it("refuse far fewer rows than stored (under 80%)", () => {
    expect(mtrRefusal(read(rows.slice(0, 80)), 100)).toBeNull();
    expect(mtrRefusal(read(rows.slice(0, 79)), 100)).toMatch(/fewer than 80% of the 100 stored/);
  });

  it("refuse a header that is not the MTR sheet's row 2 (a moved column, or the title row)", () => {
    const moved = [...MTR_HEADER];
    [moved[6], moved[7]] = [moved[7], moved[6]];
    expect(mtrRefusal(read(rows, moved), 100)).toMatch(/column G: 'MTR QTY', expected 'MTR#'/);
    expect(mtrRefusal(read(rows, ["Material Transfer From SF01-PF01 (MTR's)"]), 100)).toMatch(/Unexpected header in column A/);
    expect(mtrRefusal(read(rows, []), 100)).toMatch(/Unexpected header/);
  });

  it("refuse dates sent as text (formatted values): the engine counts a supply only on a date serial", () => {
    const shown = rows.map((r, i) => [`${(i % 28) + 1}-11-2025`, ...r.slice(1)]);
    expect(mtrRefusal(read(shown), 100)).toMatch(/unformatted values/);
    // a few text dates among serials, as the MTR sheet has, are taken as they are
    expect(mtrRefusal(read([...shown.slice(0, 10), ...rows.slice(10)]), 100)).toBeNull();
  });
});

describe("the counts", () => {
  const a = rowOn(46364), b = rowOn(46365);

  it("compare row by row: changed in place, added or removed at the end", () => {
    expect(mtrDiff([a, a], [a, a])).toEqual({ added: 0, changed: 0, removed: 0 });
    expect(mtrDiff([a], [a, b, b])).toEqual({ added: 2, changed: 0, removed: 0 });
    expect(mtrDiff([a, a, a], [a, b])).toEqual({ added: 0, changed: 1, removed: 1 });
    expect(mtrDiff([], [a])).toEqual({ added: 1, changed: 0, removed: 0 });
  });

  it("tell a number from the same text", () => {
    expect(mtrDiff([rowOn(46364, 5)], [rowOn(46364, "5")]).changed).toBe(1);
  });
});
