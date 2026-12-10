import { describe, expect, it } from "vitest";
import type { Cell } from "./engine";
import { serialOf } from "@/lib/domain/dates";
import { LIST_MAX, MAX_ROWS, MTR_HEADER, MtrSyncRefused, isoTimeOf, mtrDates, mtrFromBody, mtrFromSheet, mtrKeyOf, mtrPlan, mtrReadAtOf, mtrRefusal, textDay, type MtrRead, type MtrStored } from "./mtrSync";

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

  it("takes 2020-01-01 as the earliest date when the sheet has no date serial in range", () => {
    const d = mtrDates(read([line("17-11-2025", 1, "A"), line("01-01-2001", 1, "B"), line("23-12-2030", 1, "C")]), DEC_10);
    expect(d.counts).toEqual({ textDates: 3, textDatesConverted: 1, datesCorrected: 0, datesSkipped: 2 });
    expect(d.skipped[0].why).toMatch(/^2001-01-01 is before 2020-01-01;/);
  });

  // Codex's review 10-12: a number in column A was taken as a day, whatever it was
  it("calls a number date out of range a typo too, set right by the same rule (20261210 typed for 10-12-2026)", () => {
    const d = mtrDates(read([line(day("2026-12-09"), 1, "M"), line(20261210, 1, "M")]), DEC_10);
    expect(d.read.rows[1]).toEqual(line(day("2026-12-09"), 1, "M"));
    expect(d.corrected).toEqual([{ row: 4, mtr: "M", text: "20261210", used: "2026-12-09", why: "20261210 is after 2026-12-17; the other lines of M are dated 2026-12-09" }]);
    expect(d.counts).toEqual({ textDates: 0, textDatesConverted: 0, datesCorrected: 1, datesSkipped: 0 });
  });

  it("leaves a number date out of range out when nothing settles it (as text: no day, counted by the guard)", () => {
    const d = mtrDates(read([line(day("2025-12-22"), 1, "A"), line(20261210, 1, "M"), line(3, 1, "N"), line(day("2025-12-24"), 1, "B")]), DEC_10);
    expect(d.read.rows.map((r) => r[0])).toEqual([day("2025-12-22"), "20261210", "3", day("2025-12-24")]);
    expect(d.skipped.map((x) => [x.row, x.text, x.why.split(";")[0]])).toEqual([[4, "20261210", "20261210 is after 2026-12-17"], [5, "3", "3 is before 2025-12-22, the sheet's first date"]]);
    expect(d.counts).toEqual({ textDates: 0, textDatesConverted: 0, datesCorrected: 0, datesSkipped: 2 });
    expect(mtrRefusal(d.read, 0)?.reason).toBe("unreadable"); // 2 of 4 left with no date
  });

  it("never takes a number out of range as the sheet's earliest date (a text date is judged against the real ones)", () => {
    const d = mtrDates(read([line(5, 1, "A"), line(day("2025-11-03"), 1, "B"), line("03-11-2019", 1, "C")]), DEC_10);
    expect(d.skipped.find((x) => x.mtr === "C")?.why).toMatch(/^2019-11-03 is before 2025-11-03, the sheet's first date/);
  });

  it("leaves a blank or unreadable date out, as before", () => {
    const d = mtrDates(read([line(46364), line(""), line(" "), line("Done")]), DEC_10);
    expect(d.read.rows.slice(1).map((r) => r[0])).toEqual(["", " ", "Done"]);
    expect(d.skipped.map((x) => [x.row, x.why])).toEqual([[4, "no date"], [5, "no date"], [6, "not a date"]]);
    expect(d.counts).toEqual({ textDates: 3, textDatesConverted: 0, datesCorrected: 0, datesSkipped: 3 });
  });

  it("never fails on a column A of numbers no day can be (the header guard refuses such a sheet)", () => {
    const d = mtrDates(read([line(1e15, 1, "A"), line("17-11-2025", 1, "B")]), DEC_10);
    expect(d.skipped).toEqual([{ row: 3, mtr: "A", text: "1000000000000000", used: null, why: expect.stringMatching(/^1000000000000000 is after 2026-12-17;/) }]);
    expect(d.counts.textDatesConverted).toBe(1);
  });

  it("leaves the rows dated as serials as they are", () => {
    const r = read([line(46364), line(46365)]);
    expect(mtrDates(r, DEC_10).read.rows).toEqual(r.rows);
  });

  it("gives the same rows every hour: the same sheet twice is the same result, and a second run changes nothing", () => {
    const one = mtrDates(sheet(), DEC_10), two = mtrDates(sheet(), DEC_10);
    expect(two).toEqual(one);
    const p = mtrPlan(held(one.read.rows), mtrDates(sheet(), DEC_10).read.rows);
    expect(p.counts).toMatchObject({ added: 0, changed: 0, gone: 0, revived: 0, missing: 0 });
    // in any row order of the sheet, each row gets the same day
    const back = read([...sheet().rows].reverse());
    expect(mtrDates(back, DEC_10).read.rows).toEqual([...one.read.rows].reverse());
  });

  it("keeps each row's key: a stored text date read as a day is that row changed in place, column A only", () => {
    const stored = held(sheet().rows, 100);
    const d = mtrDates(sheet(), DEC_10).read, p = mtrPlan(stored, d.rows, d.sheetRows);
    expect(p.counts).toMatchObject({ read: 6, stored: 6, added: 0, changed: 3, gone: 0, missing: 0 });
    expect(p.details.held.map((h) => [h.row, h.why])).toEqual([[7, "no date the engine can count ('23-12-2030')"]]); // its stored row as it was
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

  // Codex's review 10-12: one guard for every row the engine cannot count, its date or its quantity
  it("refuse more than 10% of the rows the engine cannot count: no date after the text dates are read, or a quantity not a number", () => {
    const blank = (k: number) => rows.map((r, i) => (i < k ? ["", ...r.slice(1)] : r));
    const qty = (k: number, v: Cell) => rows.map((r, i) => (i < k ? [...r.slice(0, 7), v, ...r.slice(8)] : r));
    expect(why(read(blank(10)), 100)).toBeNull(); // exactly 10%
    expect(mtrRefusal(read(blank(11)), 100)).toEqual({ reason: "unreadable", message: expect.stringMatching(/^11 of the 100 rows cannot be counted \(11 with no date the engine can count, 0 with a quantity that is not a number\)/) });
    expect(why(read(qty(10, "8+2")), 100)).toBeNull(); // a few, as the MTR sheet has ('8+2', '20 Lit'): their keys held
    expect(mtrRefusal(read(qty(11, "bad")), 100)?.message).toMatch(/^11 of the 100 rows cannot be counted \(0 with no date the engine can count, 11 with a quantity/);
    expect(why(read(qty(11, "")), 100)).toBe("unreadable"); // a blank quantity is none either
    expect(why(read(blank(6).map((r, i) => (i >= 6 && i < 11 ? [...r.slice(0, 7), "x", ...r.slice(8)] : r))), 100)).toBe("unreadable"); // 6 + 5
    // formatted values: every quantity text
    expect(why(read(rows.map((r) => [...r.slice(0, 7), String(r[7]), ...r.slice(8)])), 100)).toBe("unreadable");
    // a text date counts as unreadable only when the sync could not read it: the guard runs after mtrDates
    const text = rows.map((r, i) => [`${(i % 28) + 1}-11-2025`, ...r.slice(1)]);
    expect(why(read(text), 100)).toBe("unreadable");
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
    expect(p.details.gone).toEqual([{ rowNo: 2, key: `${k} #3`, cells: line(46366, 1) }]); // one row left for two: no guess
    expect(p.details.added).toEqual([`${k} #4`, `${k} #5`]);
  });
});

/** The stored rows after a run, as saveMtrRows writes its plan: updated and revived in place, gone kept, new ones after. */
const apply = (stored: readonly MtrStored[], p: ReturnType<typeof mtrPlan>): MtrStored[] => {
  const next = stored.map((r) => ({ ...r }));
  const at = (n: number) => next.find((r) => r.rowNo === n)!;
  for (const u of p.update) at(u.rowNo).cells = u.cells;
  for (const u of p.revive) Object.assign(at(u.rowNo), { cells: u.cells, gone: false });
  for (const n of p.gone) at(n).gone = true;
  let last = Math.max(-1, ...next.map((r) => r.rowNo));
  for (const cells of p.insert) next.push({ rowNo: ++last, cells });
  return next;
};
const live = (s: readonly MtrStored[]) => s.filter((r) => !r.gone).map((r) => r.cells);
const total = (rows: readonly Cell[][]) => rows.reduce((t, r) => t + (r[7] as number), 0);
/** The rows as a multiset, to compare whatever their order. */
const bag = (rows: readonly Cell[][]) => rows.map((r) => JSON.stringify(r)).sort();
const nothing = (p: ReturnType<typeof mtrPlan>) => ({ update: p.update, revive: p.revive, gone: p.gone, insert: p.insert });
const NONE = { update: [], revive: [], gone: [], insert: [] };

describe("ADR 0008: what a run does to the stored rows", () => {
  const a = line(46364, 5, "M-1"), b = line(46364, 5, "M-2"), c = line(46365, 3, "M-3");
  const K1 = "M-1 | S01408-1 | 12006E18M15 | Tank | FB-022";

  it("nothing, when the sheet has the same rows", () => {
    const p = mtrPlan(held([a, b, a]), [a, b, a]);
    expect(p.counts).toEqual({ read: 3, stored: 3, added: 0, changed: 0, gone: 0, revived: 0, missing: 0, badQty: 0 });
    expect(nothing(p)).toEqual(NONE);
  });

  it("inserts a new key, in sheet order, wherever it is in the sheet", () => {
    const p = mtrPlan(held([a, b]), [c, a, b, line(46366, 1, "M-4")]);
    expect(p.insert).toEqual([c, line(46366, 1, "M-4")]);
    expect(p.counts).toMatchObject({ added: 2, changed: 0, gone: 0 });
    expect(p.details.added).toEqual(["M-3 | S01408-1 | 12006E18M15 | Tank | FB-022 #1", "M-4 | S01408-1 | 12006E18M15 | Tank | FB-022 #1"]);
  });

  it("updates a corrected quantity, date, status or MO in place, its row number kept", () => {
    const a2 = [...a];
    a2[7] = 9;
    a2[0] = 46370;
    const p = mtrPlan(held([a, b], 40), [a2, b]);
    expect(p.update).toEqual([{ rowNo: 40, cells: a2 }]);
    expect(p.insert).toEqual([]);
    expect(p.details.changed).toEqual([{ rowNo: 40, key: `${K1} #1`, cols: ["A", "H"] }]);
  });

  // Codex's review 10-12: a row kept but still counted made the engine count what the sheet no longer has
  it("makes a row the sheet no longer has gone: kept, listed with its cells, no longer counted", () => {
    const p = mtrPlan(held([a, b, c]), [a, c]);
    expect(p.gone).toEqual([1]);
    expect(p.details.gone).toEqual([{ rowNo: 1, key: "M-2 | S01408-1 | 12006E18M15 | Tank | FB-022 #1", cells: b }]);
    expect(p.counts).toMatchObject({ read: 2, stored: 3, gone: 1, missing: 1 });
    expect(nothing(p)).toMatchObject({ update: [], revive: [], insert: [] });
    expect(bag(live(apply(held([a, b, c]), p)))).toEqual(bag([a, c]));
  });

  it("revives a gone row the sheet has again, in place, the cells it had listed", () => {
    const stored = [...held([a]), { rowNo: 1, cells: b, gone: true }];
    const p = mtrPlan(stored, [a, b]);
    expect(p.revive).toEqual([{ rowNo: 1, cells: b }]);
    expect(p.details.revived).toEqual([{ rowNo: 1, key: "M-2 | S01408-1 | 12006E18M15 | Tank | FB-022 #1", was: b, cols: [] }]);
    expect(p.counts).toMatchObject({ stored: 1, revived: 1, missing: 0, added: 0 });
    // back with a cell changed: the one row of its key, the one stored: revived with the new cells
    const b2 = line(46364, 6, "M-2");
    const q = mtrPlan(stored, [a, b2]);
    expect(q.revive).toEqual([{ rowNo: 1, cells: b2 }]);
    expect(q.details.revived[0]).toMatchObject({ was: b, cols: ["H"] });
  });

  it("takes a live twin before a gone one: nothing revived for nothing", () => {
    const p = mtrPlan([...held([a]), { rowNo: 1, cells: a, gone: true }], [a]);
    expect(nothing(p)).toEqual(NONE);
    expect(p.counts).toMatchObject({ stored: 1, missing: 1 }); // the gone one stays so
  });

  it("a row gone long ago never stops its key's live row being corrected in place (pairs with the live rows first)", () => {
    const ten = line(46364, 10, "M-1"), five = line(46363, 5, "M-1"), twelve = line(46364, 12, "M-1");
    const stored = [...held([ten]), { rowNo: 1, cells: five, gone: true }];
    const p = mtrPlan(stored, [twelve]);
    expect(nothing(p)).toEqual({ update: [{ rowNo: 0, cells: twelve }], revive: [], gone: [], insert: [] });
    expect(p.counts).toMatchObject({ stored: 1, changed: 1, missing: 1 }); // the gone 5 stays gone
    expect(total(live(apply(stored, p)))).toBe(12);
    // no live row left: the gone one is the key's one row, revived with the new cells
    expect(nothing(mtrPlan([{ rowNo: 1, cells: five, gone: true }], [twelve]))).toEqual({ update: [], revive: [{ rowNo: 1, cells: twelve }], gone: [], insert: [] });
  });

  it("lists every row revived with other cells (their old cells are nowhere else), twins LIST_MAX at most", () => {
    const n = LIST_MAX + 20, olds = Array.from({ length: n }, (_, i) => line(46364, 10, `M-${i}`));
    const gone = olds.map((cells, rowNo) => ({ rowNo, cells, gone: true }));
    const back = mtrPlan(gone, olds.map((c) => line(46364, 11, c[6] as string)));
    expect(back.counts.revived).toBe(n);
    expect(back.details.revived).toHaveLength(n);
    expect(back.details.revived.every((x, i) => x.was === olds[i] && x.cols.join() === "H")).toBe(true);
    const twins = mtrPlan(gone, olds);
    expect(twins.counts.revived).toBe(n);
    expect(twins.details.revived).toHaveLength(LIST_MAX);
  });

  it("never folds true duplicates into one, nor doubles them", () => {
    expect(mtrPlan(held([a]), [a, a, a]).insert).toEqual([a, a]); // two more of the same line
    expect(nothing(mtrPlan(held([a, a, a]), [a, a, a]))).toEqual(NONE);
    expect(mtrPlan(held([a, a, a]), [a, a]).gone).toEqual([2]); // one gone: kept, not counted
  });

  it("a split quantity (the same MTR line twice): both parts new, the whole one gone (10 → 7 + 3)", () => {
    const whole = held([line(46364, 10, "M-1")]), seven = line(46364, 7, "M-1"), three = line(46364, 3, "M-1");
    const p = mtrPlan(whole, [seven, three]);
    expect(nothing(p)).toEqual({ update: [], revive: [], gone: [0], insert: [seven, three] });
    expect(total(live(apply(whole, p)))).toBe(10);
  });

  it("tells a number from the same text in a cell, but not in the key", () => {
    const x = line(46364), y = line(46364);
    x[9] = 5;
    y[9] = "5";
    const p = mtrPlan(held([x]), [y]);
    expect(p.counts).toMatchObject({ added: 0, changed: 1 });
    expect(p.details.changed[0].cols).toEqual(["J"]);
  });

  it("lists at most LIST_MAX keys of each kind, the counts whole", () => {
    const many = Array.from({ length: LIST_MAX + 5 }, (_, i) => line(46364, 1, `N-${i}`));
    const p = mtrPlan([], many);
    expect(p.counts).toMatchObject({ added: LIST_MAX + 5 });
    expect(p.details.added).toHaveLength(LIST_MAX);
    const q = mtrPlan(held(many), []);
    expect(q.counts).toMatchObject({ gone: LIST_MAX + 5 });
    expect(q.details.gone).toHaveLength(LIST_MAX);
  });

  it("leaves empty stored rows out of the comparison (not gone)", () => {
    expect(mtrPlan(held([a, Array(10).fill("")]), [a]).counts).toMatchObject({ stored: 1, gone: 0 });
  });

  // Beda's review 10-12: by place alone, a row gone from among others of its key shifted the rest onto the wrong rows
  it("makes the very row the sheet lost gone, the other rows of its key untouched", () => {
    const d1 = line(46364, 7, "M-1"), d2 = line(46365, 3, "M-1"), d3 = line(46366, 2, "M-1");
    const p = mtrPlan(held([d1, d2, d3], 10), [d2, d3]);
    expect(nothing(p)).toEqual({ update: [], revive: [], gone: [10], insert: [] });
  });

  it("takes a row put in among others of its key as one new row, nothing else changed", () => {
    const d1 = line(46364, 7, "M-1"), d2 = line(46365, 3, "M-1"), mid = line(46364, 5, "M-1");
    const p = mtrPlan(held([d1, d2]), [d1, mid, d2]);
    expect(nothing(p)).toEqual({ ...NONE, insert: [mid] });
  });

  it("a correction among others of its key updates that row, wherever it sits", () => {
    const d1 = line(46364, 7, "M-1"), d2 = line(46365, 3, "M-1"), d3 = line(46366, 2, "M-1"), d2b = line(46365, 4, "M-1");
    const p = mtrPlan(held([d1, d2, d3], 10), [d1, d2b, d3]);
    expect(p.update).toEqual([{ rowNo: 11, cells: d2b }]);
    expect(p.counts).toMatchObject({ added: 0, changed: 1, gone: 0 });
  });

  it("pairs no rows when they match alike (one sheet row for two stored ones of the same day): new row, both gone", () => {
    const p = mtrPlan(held([line(46364, 10, "M-1"), line(46364, 20, "M-1")]), [line(46364, 25, "M-1")]);
    expect(nothing(p)).toEqual({ update: [], revive: [], gone: [0, 1], insert: [line(46364, 25, "M-1")] });
  });

  it("compares no huge key cell by cell: its rows read are new, its stored ones gone", () => {
    const many = (n: number, qty: number) => Array.from({ length: n }, (_, i) => line(46000 + i, qty, ""));
    const t0 = Date.now();
    expect(mtrPlan(held(many(3000, 1)), many(3000, 2)).counts).toMatchObject({ changed: 0, added: 3000, gone: 3000 });
    expect(nothing(mtrPlan(held(many(3000, 1)), many(3000, 1)))).toEqual(NONE); // twins still taken
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

// Codex's re-review 10-12 (#1, #4): rows kept but still counted made the engine's total drift from the sheet's
describe("ADR 0008: the rows counted are always the sheet's", () => {
  const others = Array.from({ length: 98 }, (_, i) => line(46300 + i, 1, `O-${i}`));
  const run = (key: Cell[][], sheet: Cell[][]) => {
    const stored = held([...others.slice(0, 50), ...key, ...others.slice(50)]);
    const rows = [...others.slice(0, 50), ...sheet, ...others.slice(50)];
    expect(mtrRefusal(read(rows), stored.length)).toBeNull(); // 99 of 100: the guard lets it through
    const p = mtrPlan(stored, rows);
    const after = apply(stored, p);
    return { p, after, m1: total(live(after).filter((r) => r[6] === "M-1")), all: total(live(after)), sheet: total(rows) };
  };
  const ten = line(46364, 10, "M-1"), twenty = line(46365, 20, "M-1");

  it("[10, 20] stored, the sheet's 20 → 25 on the same date, the 10 gone: 25 counted (not 55)", () => {
    const r = run([ten, twenty], [line(46365, 25, "M-1")]);
    expect(r.m1).toBe(25);
    expect(r.all).toBe(r.sheet);
    expect(r.p.gone).toHaveLength(2); // one row read for two stored: no guess, both kept and listed
  });

  it("the same with the date changed too: 25 counted (not 45)", () => {
    const r = run([ten, twenty], [line(46370, 25, "M-1")]);
    expect(r.m1).toBe(25);
    expect(r.all).toBe(r.sheet);
  });

  it("[10, 20] stored on one day, one 25 read on it: 25", () => {
    const r = run([line(46364, 10, "M-1"), line(46364, 20, "M-1")], [line(46364, 25, "M-1")]);
    expect(r.m1).toBe(25);
    expect(r.all).toBe(r.sheet);
  });

  it("whatever the sheet becomes, the live rows are its rows; the same sheet again changes nothing; no row is ever deleted", () => {
    let seed = 20261210;
    const rnd = (n: number) => { // mulberry32: the same cases every run
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (((t ^ (t >>> 14)) >>> 0) % n);
    };
    const any = () => line(46360 + rnd(3), 1 + rnd(4), `M-${rnd(4)}`, rnd(4) ? "Tank" : "Box");
    let stored: MtrStored[] = [];
    let sheet: Cell[][] = [];
    const seen = { update: 0, revive: 0, gone: 0, insert: 0 };
    for (let n = 0; n < 400; n++) {
      // the next sheet: a row dropped, added, changed (date or quantity), or moved, a few at once
      const next = [...sheet];
      for (let k = 1 + rnd(3); k > 0; k--) {
        const i = rnd(next.length + 1), what = rnd(4);
        if (what === 0 && next.length) next.splice(i % next.length, 1);
        else if (what === 1 || !next.length) next.splice(i, 0, any());
        else if (what === 2) { const r = [...next[i % next.length]]; r[rnd(2) ? 0 : 7] = rnd(2) ? 46360 + rnd(3) : 1 + rnd(4); next[i % next.length] = r; }
        else next.push(...next.splice(i % next.length, 1));
      }
      sheet = next;
      const p = mtrPlan(stored, sheet);
      for (const k of Object.keys(seen) as (keyof typeof seen)[]) seen[k] += p[k].length;
      const after = apply(stored, p);
      expect(bag(live(after)), `run ${n}`).toEqual(bag(sheet));
      expect(total(live(after))).toBe(total(sheet));
      expect(after.length).toBeGreaterThanOrEqual(stored.length);
      expect(nothing(mtrPlan(after, sheet)), `run ${n} again`).toEqual(NONE);
      stored = after;
    }
    expect(Object.values(seen).every((v) => v > 20), JSON.stringify(seen)).toBe(true); // every kind of change met
  });
});

// Codex's re-review 10-12 (#4): 'bad' as a quantity overwrote a valid one
describe("a row read that the engine cannot count", () => {
  const twelve = line(46364, 12, "M-1"), K1 = "M-1 | S01408-1 | 12006E18M15 | Tank | FB-022";

  it("never overwrites its stored row: a quantity that is not a number leaves the key as it was, listed and counted", () => {
    const p = mtrPlan(held([twelve]), [line(46364, "bad", "M-1")], [9]);
    expect(nothing(p)).toEqual(NONE);
    expect(p.counts).toMatchObject({ badQty: 1, changed: 0, gone: 0 });
    expect(p.details.held).toEqual([{ row: 9, key: K1, why: "MTR QTY 'bad' is not a number" }]);
    expect(mtrPlan(held([twelve]), [line(46364, "", "M-1")]).counts).toMatchObject({ badQty: 1, changed: 0 }); // blank too
  });

  it("holds its whole key: no row of it gone, none added, until the sheet is set right", () => {
    const p = mtrPlan(held([twelve, line(46365, 3, "M-1")]), [line(46364, "8+2", "M-1"), line(46366, 4, "M-1")]);
    expect(nothing(p)).toEqual(NONE);
    expect(mtrPlan(held([twelve]), [twelve, line(46365, "x", "M-1")]).insert).toEqual([]);
    // a new key with such a row: nothing taken; set right, it comes in
    expect(mtrPlan([], [line(46364, "20 Lit", "M-9")]).insert).toEqual([]);
    expect(mtrPlan([], [line(46364, 20, "M-9")]).insert).toEqual([line(46364, 20, "M-9")]);
  });

  it("holds a key with a row left with no date too, its gone rows still counted as missing", () => {
    const p = mtrPlan([...held([twelve]), { rowNo: 1, cells: line(46365, 3, "M-1"), gone: true }], [line("23-12-2030", 12, "M-1")], [4]);
    expect(nothing(p)).toEqual(NONE);
    expect(p.counts).toMatchObject({ stored: 1, missing: 1, badQty: 0 });
    expect(p.details.held).toEqual([{ row: 4, key: K1, why: "no date the engine can count ('23-12-2030')" }]);
  });
});

describe("readAt, strictly (Codex's third review)", () => {
  const now = new Date("2026-12-10T05:00:00Z");
  it("takes a full ISO 8601 time with its zone, and only that", () => {
    expect(isoTimeOf("2026-12-10T05:00:03Z")?.toISOString()).toBe("2026-12-10T05:00:03.000Z");
    expect(isoTimeOf("2026-12-10T08:00:03.120+03:00")?.toISOString()).toBe("2026-12-10T05:00:03.120Z"); // n8n's $now.toISO()
    expect(isoTimeOf("2026-12-09T23:30:00-05:30")?.toISOString()).toBe("2026-12-10T05:00:00.000Z");
    expect(isoTimeOf("2026-12-10T05:00:03.5Z")?.toISOString()).toBe("2026-12-10T05:00:03.500Z");
    expect(isoTimeOf("2024-02-29T00:00:00Z")?.toISOString()).toBe("2024-02-29T00:00:00.000Z"); // a leap day is a day
    for (const v of [0, "0", 46366, "2026-12-10", "2026-12-10T05:00:03", "2026-12-10T05:00Z", "2026-12-10 05:00:03Z", "2026-02-30T05:00:03Z",
      "2025-02-29T05:00:03Z", "2026-13-01T05:00:03Z", "2026-12-10T24:00:00Z", "2026-12-10T05:60:00Z", "2026-12-10T05:00:60Z",
      "2026-12-10T05:00:03+15:00", "2026-12-10T05:00:03+03:60", "0099-12-10T05:00:03Z", "Thu, 10 Dec 2026 05:00:03 GMT", " 2026-12-10T05:00:03Z", null, undefined, {},
      "2026-12-10T05:00:03.1234Z", "2026-12-10T05:00:03.000001Z", "2026-12-10T05:00:03.Z"]) // more than milliseconds: the watermark keeps ms only
      expect([v, isoTimeOf(v)]).toEqual([v, null]);
  });
  it("is required, and never more than 5 minutes after the server's clock", () => {
    expect(mtrReadAtOf({ readAt: "2026-12-10T05:04:59Z" }, now).toISOString()).toBe("2026-12-10T05:04:59.000Z");
    expect(mtrReadAtOf({ readAt: "2026-12-10T08:05:00+03:00" }, now).toISOString()).toBe("2026-12-10T05:05:00.000Z"); // 5 minutes exactly
    for (const readAt of [undefined, "0", "2026-12-10", "2026-02-30T05:00:03Z", "2026-12-10T05:05:01Z", "2026-12-10T05:00:03.1234Z"])
      expect(() => mtrReadAtOf({ readAt }, now)).toThrow(expect.objectContaining({ status: 400, reason: "bad-body" }));
  });
});

// Codex's reviews 3 and 4: a row dated after today + 7 is taken by a later day's run, listed as dated ahead (no 'released' label)
describe("rows taken dated ahead", () => {
  const TODAY = 46366, soon = line(46369, 5, "M-1"), K1 = "M-1 | S01408-1 | 12006E18M15 | Tank | FB-022";
  const why = "taken, dated 2026-12-13 (after today, within today + 7)";

  it("lists a row taken now that is dated after today: added, revived, or its date changed", () => {
    expect(mtrPlan([], [soon], [8], TODAY).details.ahead).toEqual([{ row: 8, key: `${K1} #1`, date: "2026-12-13", why }]);
    expect(mtrPlan([{ rowNo: 0, cells: soon, gone: true }], [soon], [8], TODAY).details.ahead).toEqual([{ row: 8, key: `${K1} #1`, date: "2026-12-13", why }]);
    expect(mtrPlan(held([line(46360, 5, "M-1")]), [soon], [8], TODAY).details.ahead).toEqual([{ row: 8, key: `${K1} #1`, date: "2026-12-13", why }]);
  });

  it("lists nothing for a row counted already, a row dated today or before, or with no day given", () => {
    expect(mtrPlan(held([soon]), [soon], [8], TODAY).details.ahead).toEqual([]); // stored as it is
    expect(mtrPlan(held([soon]), [line(46369, 6, "M-1")], [8], TODAY).details.ahead).toEqual([]); // its qty changed, not its date
    expect(mtrPlan([], [line(TODAY, 5, "M-1")], [8], TODAY).details.ahead).toEqual([]);
    expect(mtrPlan([], [soon], [8]).details.ahead).toEqual([]);
  });
});
