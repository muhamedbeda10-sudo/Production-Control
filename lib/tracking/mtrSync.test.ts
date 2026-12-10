import { describe, expect, it } from "vitest";
import type { Cell } from "./engine";
import { serialOf } from "./views";
import { LIST_MAX, MAX_ROWS, MTR_HEADER, MtrSyncRefused, mtrDates, mtrFromBody, mtrFromSheet, mtrKeyOf, mtrPlan, mtrRefusal, textDay, type MtrRead } from "./mtrSync";

// The hourly MTR sync's pure part: the MTR sheet's rows → the engine's 'mtr' rows (the planning sheet's reading), the
// guards before anything is written, and the row key: what a run inserts, updates in place or finds missing.

// the MTR sheet's row 2 as the Sheets API gives it (a trailing space in 'Month ', K and L after the engine's ten)
const HEAD = ["Date", "Month ", "SOI#", "MSN#", "Product Name", "Product CODE", "MTR#", "MTR QTY", "MTR Status", "MO Number", " MO Status", "PP File Status"];
const ROW = [45964, "Nov Plan 2025", "S00908-1", "14005E13M11", "Cable BOX", "FB-024-09998S11", "SF01/INT/00248", 12, "Done", "", "Done"];
const ROW_SHOWN = ["03-11-2025", "Nov Plan 2025", "S00908-1", "14005E13M11", "Cable BOX", "FB-024-09998S11", "SF01/INT/00248", "12", "Done", "", "Done"];
const STORED = [45964, "Nov Plan 2025", "S00908-1", "14005E13M11", "Cable BOX", "FB-024-09998S11", "SF01/INT/00248", 12, "Done", ""];

const read = (rows: Cell[][], header: string[] = [...MTR_HEADER]): MtrRead => ({ header, rows, sheetRows: rows.map((_, i) => i + 3) });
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
    expect(r.sheetRows).toEqual([3, 5]); // each row's row in the MTR sheet, the gaps kept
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

const DEC_10 = serialOf("2026-12-10")!;
const day = (iso: string) => serialOf(iso)!;

describe("a date typed as text", () => {
  it("reads dd-mm-yyyy and its kin as the day serial", () => {
    const nov17 = day("2025-11-17");
    for (const t of ["17-11-2025", " 17-11-2025 ", "17/11/2025", "17.11.2025", "17 11 2025", "17-11-25", "17-Nov-2025", "17 November 2025", "17-nov-25", "Mon 17-11-2025", "Monday, 17-Nov-2025", "Mon. 17/11/2025"]) {
      expect(textDay(t), t).toBe(nov17);
    }
    expect(textDay("3-2-2026")).toBe(day("2026-02-03")); // day first, as the factory writes it
    expect(textDay("31-05-2026")).toBe(day("2026-05-31"));
  });

  it("reads a long text at once (a cell of spaces never stalls the run)", () => {
    const t = Date.now();
    expect(textDay(`1${" ".repeat(50_000)}1${" ".repeat(50_000)}x`)).toBeNull();
    expect(textDay("Wednesday, 17 September 2025")).toBe(day("2025-09-17"));
    expect(Date.now() - t).toBeLessThan(100);
  });

  it("is no day when it is not one", () => {
    for (const t of ["", "  ", "31-02-2026", "17-13-2025", "00-11-2025", "17-11", "17-Xyz-2025", "2025-11-17", "17-11-2025 x", "Done", "45964"]) {
      expect(textDay(t), t).toBeNull();
    }
  });
});

describe("the text dates of a sync (Beda 10-12, option 2)", () => {
  // MTR 00456 on 23-12-2025 with two drag-filled years, 00457 / 00458 alone among rows of different days: the sheet's own case
  const sheet = (): MtrRead => read([
    line(day("2025-12-22"), 1, "M-455"),
    line("23-12-2025", 2, "M-456"),
    line("23-12-2028", 3, "M-456"),
    line(day("2025-12-23"), 4, "M-456"),
    line("23-12-2030", 5, "M-457"),
    line("24-12-2025", 6, "M-459"),
  ]);

  it("reads a plausible text date as it is, into column A only", () => {
    const d = mtrDates(sheet(), DEC_10);
    expect(d.read.rows[1]).toEqual(line(day("2025-12-23"), 2, "M-456"));
    expect(d.read.rows[5][0]).toBe(day("2025-12-24"));
    expect(d.read.sheetRows).toEqual(sheet().sheetRows);
  });

  it("sets a typo right from the other lines of its MTR#, all on one day", () => {
    const d = mtrDates(sheet(), DEC_10);
    expect(d.read.rows[2]).toEqual(line(day("2025-12-23"), 3, "M-456"));
    expect(d.corrected).toEqual([{ row: 5, mtr: "M-456", text: "23-12-2028", used: "2025-12-23", why: "2028-12-23 is after 2026-12-17; the other lines of M-456 are dated 2025-12-23" }]);
  });

  it("leaves a typo out when nothing settles it: alone in its MTR#, the rows around it on different days", () => {
    const d = mtrDates(sheet(), DEC_10);
    expect(d.read.rows[4]).toEqual(line("23-12-2030", 5, "M-457")); // kept as text: the engine leaves it out, as before
    expect(d.skipped).toEqual([{ row: 7, mtr: "M-457", text: "23-12-2030", used: null, why: "2030-12-23 is after 2026-12-17; no other line of its MTR# is dated, and the rows above and below it differ (2025-12-23 / 2025-12-24)" }]);
    expect(d.counts).toEqual({ textDates: 4, textDatesConverted: 2, datesCorrected: 1, datesSkipped: 1 });
  });

  it("sets a typo right from the rows around it when they agree and its MTR# has no other dated line", () => {
    const d = mtrDates(read([line(day("2026-02-24"), 1, "A"), line("2-24-2026", 1, "B"), line("24-02-2062", 1, "C"), line("24-02-2026", 1, "D")]), DEC_10);
    expect(d.read.rows[2][0]).toBe(day("2026-02-24"));
    expect(d.corrected[0]).toMatchObject({ row: 5, mtr: "C", used: "2026-02-24", why: expect.stringMatching(/rows above and below it are dated 2026-02-24/) });
    expect(d.skipped).toEqual([{ row: 4, mtr: "B", text: "2-24-2026", used: null, why: "not a date" }]); // month 24
  });

  it("leaves a typo out when the other lines of its MTR# have different days", () => {
    const d = mtrDates(read([line(day("2026-05-23"), 1, "M"), line("23-05-2029", 1, "M"), line(day("2026-05-24"), 1, "M")]), DEC_10);
    expect(d.skipped[0]).toMatchObject({ row: 4, used: null, why: expect.stringMatching(/other lines of M have different dates \(2026-05-23, 2026-05-24\)/) });
  });

  it("calls a date before the sheet's earliest date serial a typo too", () => {
    const d = mtrDates(read([line(day("2025-11-03"), 1, "M"), line("03-11-2015", 1, "M")]), DEC_10);
    expect(d.corrected[0]).toMatchObject({ used: "2025-11-03", why: expect.stringMatching(/^2015-11-03 is before 2025-11-03, the sheet's first date/) });
  });

  it("never takes another corrected row as a reference: only plausible dates as the sheet has them", () => {
    // both typos of one MTR#, no dated line: the rows around differ, so neither is set right by the other
    const d = mtrDates(read([line(day("2025-12-22"), 1, "A"), line("23-12-2029", 1, "M"), line("23-12-2030", 1, "M"), line(day("2025-12-24"), 1, "B")]), DEC_10);
    expect(d.counts).toMatchObject({ datesCorrected: 0, datesSkipped: 2 });
  });

  it("takes today + 7 days, no later", () => {
    const d = mtrDates(read([line(day("2025-11-03"), 1, "A"), line("17-12-2026", 1, "B"), line("18-12-2026", 1, "C"), line(day("2025-11-03"), 1, "D")]), DEC_10);
    expect(d.read.rows.map((r) => r[0])).toEqual([day("2025-11-03"), day("2026-12-17"), "18-12-2026", day("2025-11-03")]);
    expect(d.skipped[0]).toMatchObject({ row: 5, why: expect.stringMatching(/^2026-12-18 is after 2026-12-17; .* differ \(2026-12-17 \/ 2025-11-03\)$/) });
    expect(d.counts).toMatchObject({ textDatesConverted: 1, datesSkipped: 1 });
    // tomorrow it is taken as it is
    expect(mtrDates(read([line(day("2025-11-03"), 1, "A"), line("18-12-2026", 1, "C")]), DEC_10 + 1).counts.textDatesConverted).toBe(1);
  });

  it("has no earliest date when the sheet has no date serial at all: the text dates up to today + 7 are taken", () => {
    const d = mtrDates(read([line("17-11-2025", 1, "A"), line("01-01-2001", 1, "B"), line("23-12-2030", 1, "C")]), DEC_10);
    expect(d.counts).toEqual({ textDates: 3, textDatesConverted: 2, datesCorrected: 0, datesSkipped: 1 });
  });

  it("leaves a blank or unreadable date out, as before", () => {
    const d = mtrDates(read([line(46364), line(""), line(" "), line("Done")]), DEC_10);
    expect(d.read.rows.slice(1).map((r) => r[0])).toEqual(["", " ", "Done"]);
    expect(d.skipped.map((x) => [x.row, x.why])).toEqual([[4, "no date"], [5, "no date"], [6, "not a date"]]);
    expect(d.counts).toEqual({ textDates: 3, textDatesConverted: 0, datesCorrected: 0, datesSkipped: 3 });
  });

  it("never fails on a column A of numbers no day can be (the header guard refuses such a sheet)", () => {
    const d = mtrDates(read([line(1e15, 1, "A"), line("17-11-2025", 1, "B")]), DEC_10);
    expect(d.skipped[0].why).toMatch(/^2025-11-17 is before 1000000000000000, the sheet's first date/);
  });

  it("leaves the rows dated as serials as they are", () => {
    const r = read([line(46364), line(46365)]);
    expect(mtrDates(r, DEC_10).read.rows).toEqual(r.rows);
  });

  it("gives the same rows every hour: the same sheet twice is the same result, and a second run changes nothing", () => {
    const one = mtrDates(sheet(), DEC_10), two = mtrDates(sheet(), DEC_10);
    expect(two).toEqual(one);
    const p = mtrPlan(held(one.read.rows), mtrDates(sheet(), DEC_10).read.rows);
    expect(p.counts).toMatchObject({ added: 0, changed: 0, missing: 0 });
    // in any row order of the sheet, each row gets the same day
    const back = read([...sheet().rows].reverse());
    expect(mtrDates(back, DEC_10).read.rows).toEqual([...one.read.rows].reverse());
  });

  it("keeps each row's key: a stored text date read as a day is that row changed in place, column A only", () => {
    const stored = held(sheet().rows, 100);
    const p = mtrPlan(stored, mtrDates(sheet(), DEC_10).read.rows);
    expect(p.counts).toMatchObject({ read: 6, stored: 6, added: 0, changed: 3, missing: 0 });
    expect(p.details.changed.map((c) => [c.rowNo, c.cols])).toEqual([[101, ["A"]], [102, ["A"]], [105, ["A"]]]);
    expect(p.insert).toEqual([]);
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

  it("refuse formatted values (column H mostly text): the engine sums a quantity only as a number", () => {
    const shown = rows.map((r) => [...r.slice(0, 7), String(r[7]), ...r.slice(8)]);
    expect(why(read(shown), 100)).toBe("formatted-values");
    // a few text quantities ('8+2', '20 Lit'), as the MTR sheet has, are taken as they are; blanks are not counted
    expect(why(read([...shown.slice(0, 10), ...rows.slice(10)]), 100)).toBeNull();
    expect(why(read(rows.map((r, i) => (i < 60 ? [...r.slice(0, 7), "", ...r.slice(8)] : r))), 100)).toBeNull();
  });

  it("refuse more than 10% of the rows left with no date the engine can count (after the text dates are read)", () => {
    const blank = (k: number) => rows.map((r, i) => (i < k ? ["", ...r.slice(1)] : r));
    expect(why(read(blank(10)), 100)).toBeNull(); // exactly 10%
    expect(mtrRefusal(read(blank(11)), 100)).toEqual({ reason: "dates-unreadable", message: expect.stringMatching(/11 of the 100 rows have no date/) });
    // text dates are counted as unreadable only when the sync could not read them: the guard runs after mtrDates
    const text = rows.map((r, i) => [`${(i % 28) + 1}-11-2025`, ...r.slice(1)]);
    expect(why(read(text), 100)).toBe("dates-unreadable");
    expect(why(mtrDates(read(text), DEC_10).read, 100)).toBeNull();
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

  it("lists at most LIST_MAX keys of each kind, the counts whole", () => {
    const many = Array.from({ length: LIST_MAX + 5 }, (_, i) => line(46364, 1, `N-${i}`));
    const p = mtrPlan([], many);
    expect(p.counts).toMatchObject({ added: LIST_MAX + 5 });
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
