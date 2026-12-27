import { describe, expect, it } from "vitest";
import { Refused } from "./ask";
import { Ledger } from "./ledger";
import { inkOn, planBook, type MadeBlock, type MadeBookIn, type Rows } from "./madeBook";
import { Spoken } from "./spoken";

const STAGES: Rows = {
  columns: [{ id: "line", label: "line", format: "text" }, { id: "made", label: "made", format: "int" }, { id: "plan", label: "plan", format: "int" }],
  rows: [{ line: "TR", made: 30, plan: 40 }, { line: "LV", made: 5, plan: 10 }, { line: "TR", made: 10, plan: 10 }],
};
const table = (more: Partial<MadeBlock> = {}): MadeBlock => ({
  kind: "table", name: "Work", sql: "x", columns: [{ from: "line", head: "Line" }, { from: "made", head: "Made", total: "sum" }, { from: "plan", head: "Plan", total: "sum" }, { head: "Share", formula: "[Made]/[Plan]", format: "share", total: "same" }], ...more,
});
/** The file of these blocks, by what the person said. */
function file(blocks: MadeBlock[], said = "", more: Partial<MadeBookIn["sheets"][number]> = {}, ledger = new Ledger()) {
  const words = new Spoken(said), spec: MadeBookIn = { title: "Work", sheets: [{ name: "One", blocks, ...more }] };
  return planBook(spec, { rows: new Map(blocks.filter((b) => b.sql).map((b) => [b, STAGES])), value: (s) => words.value(s, ledger), words: (s) => words.text(s, ledger), formula: (s) => words.formula(s, ledger) });
}
const cell = (p: ReturnType<typeof file>, r: number, c: number, sheet = 0) => p.sheets[sheet].cells.get(`${r},${c}`);

describe("a made Excel file", () => {
  it("writes a column's formula with its result, and a total that follows the filter", () => {
    const p = file([table()]);
    expect(cell(p, 1, 1)?.v).toBe("Line");
    expect(cell(p, 2, 4)).toMatchObject({ v: 0.75, f: "B2/C2", fmt: "0%" });
    expect(cell(p, 5, 2)).toMatchObject({ v: 45, f: "SUBTOTAL(9,B2:B4)" });
    expect(cell(p, 5, 4)).toMatchObject({ v: 0.75, f: "B5/C5" });
    expect(p.sheets[0].filter).toEqual([1, 1, 4, 4]);
  });
  it("puts the rows of a group together, each with its subtotal, and counts none twice", () => {
    const p = file([table({ group: "Line" })]);
    expect([2, 3, 4, 5, 6, 7].map((r) => cell(p, r, 1)?.v)).toEqual(["TR", "TR", "Total TR", "LV", "Total LV", "Total"]);
    expect([4, 6, 7].map((r) => cell(p, r, 2)?.v)).toEqual([40, 5, 45]);
  });
  it("lets a drop-down list feed a formula", () => {
    const p = file([{ kind: "figures", items: [{ name: "Line", choose: { column: "[Work!Line]" } }, { name: "Made", formula: "SUMIFS([Work!Made],[Work!Line],{Line})" }] }, table()]);
    expect(p.sheets[0].lists).toEqual([{ at: "C2", source: "'Lists'!$A$1:$A$2" }]);
    // it opens on the one with the most, not on the first by its letters
    expect(cell(p, 2, 3)?.v).toBe("TR");
    expect(cell(p, 3, 3)?.v).toBe(40);
    expect(p.sheets[1]).toMatchObject({ name: "Lists", hidden: true });
  });
  it("writes a title longer than its sheet smaller and on more lines, never cut", () => {
    const said = "Machines of the last recorded day beside a target for each of them and how far each stands from it", long = file([{ kind: "title", text: said }, table()]), short = file([{ kind: "title", text: "Work" }, table()]);
    expect(cell(long, 2, 2)?.s).toMatchObject({ size: 12, wrap: true });
    expect(long.sheets[0].heights.get(2)).toBeGreaterThan(36);
    expect(cell(short, 2, 2)?.s).toMatchObject({ size: 18 });
    expect(cell(short, 2, 2)?.s.wrap).toBeUndefined();
  });
  it("puts words longer than their column on more lines", () => {
    const words = new Spoken(""), l = new Ledger(), t = table({ columns: [{ from: "line", head: "Line" }, { from: "made", head: "Made" }] }), rows: Rows = { ...STAGES, rows: [{ line: "Painting: Top Cover 0/1, Tank 0/1; ".repeat(4), made: 3 }, { line: "TR", made: 1 }] };
    const p = planBook({ title: "Work", sheets: [{ name: "One", blocks: [t] }] }, { rows: new Map([[t, rows]]), value: (s) => words.value(s, l), words: (s) => words.text(s, l), formula: (s) => words.formula(s, l) });
    expect(cell(p, 2, 1)?.s.wrap).toBe(true);
    expect(p.sheets[0].heights.get(2)).toBeGreaterThan(40);
    expect(p.sheets[0].heights.get(3)).toBeUndefined();
  });
  it("tries each value of a list in the formulas, and names the one that breaks them", () => {
    const rows: Rows = { ...STAGES, rows: [...STAGES.rows, { line: "Zero", made: 3, plan: 0 }] }, words = new Spoken(""), l = new Ledger();
    const made = (share: string) => { const t = table({ columns: [{ from: "line", head: "Line" }, { from: "made", head: "Made" }, { from: "plan", head: "Plan" }] }); return planBook({ title: "Work", sheets: [{ name: "One", blocks: [{ kind: "figures", items: [{ name: "Line", choose: { column: "[Work!Line]" } }, { name: "Share", formula: share }] }, t] }] }, { rows: new Map([[t, rows]]), value: (s) => words.value(s, l), words: (s) => words.text(s, l), formula: (s) => words.formula(s, l) }); };
    const share = "SUMIFS([Work!Made],[Work!Line],{Line})/SUMIFS([Work!Plan],[Work!Line],{Line})";
    expect(() => made(share)).toThrow(/With "Zero" chosen in "Line"/);
    expect(cell(made(`IFERROR(${share},0)`), 3, 3)?.v).toBe(0.8);
  });
  it("names a sheet by the record's own value, a number in it too", () => {
    const t = table(), words = new Spoken(""), l = new Ledger();
    expect(planBook({ title: "Work", sheets: [{ name: "x", split: { table: "Work", column: "Line" }, blocks: [t] }] }, { rows: new Map([[t, { ...STAGES, rows: STAGES.rows.map((r) => ({ ...r, line: "Laser 3" })) }]]), value: (s) => words.value(s, l), words: (s) => words.text(s, l), formula: (s) => words.formula(s, l) }).sheets.map((s) => s.name)).toEqual(["Laser 3"]);
  });
  it("makes a sheet for each value, and refuses blocks over each other", () => {
    expect(file([table()], "", { split: { table: "Work", column: "Line" } }).sheets.map((s) => s.name)).toEqual(["TR", "LV"]);
    expect(() => file([table(), { kind: "text", text: "Over it", at: "C3" }])).toThrow(/would stand over/);
  });
  it("takes no figure that nobody gave", () => {
    const typed = (qty: string) => [{ kind: "table", rows: [["Tank", qty]], columns: [{ head: "Part" }, { head: "Qty" }] }] as MadeBlock[];
    expect(() => file(typed("777"))).toThrow(Refused);
    expect(() => file([{ kind: "title", text: "777 units" }])).toThrow(Refused);
    expect(() => file([table({ columns: [{ from: "made", head: "Made" }, { head: "More", formula: "[Made]+777" }] })])).toThrow(Refused);
    expect(cell(file(typed("777"), "حط ٧٧٧ للتانك"), 2, 2)?.v).toBe(777);
  });
  it("says why a formula cannot stand, and one that comes back to itself", () => {
    expect(() => file([{ kind: "figures", items: [{ name: "A", formula: "{B}" }, { name: "B", formula: "{A}" }] }])).toThrow(/comes back to itself/);
    expect(() => file([table({ columns: [{ from: "made", head: "Made" }, { head: "X", formula: "[Nothing]+1" }] })])).toThrow(Refused);
    expect(() => file([table({ columns: [{ from: "made", head: "Made" }, { head: "X", formula: 'WEBSERVICE("a")' }] })])).toThrow(Refused);
  });
  it("draws a chart of a table's cells, its days written as days, its target without figures on it", () => {
    const p = file([table(), { kind: "chart", form: "combo", table: "Work", x: "Line", series: [{ column: "Made" }, { column: "Plan" }] }]);
    expect(p.sheets[0].charts[0]).toMatchObject({ catCol: "B", from: 3, to: 5, series: [{ col: "C", kind: "bar" }, { col: "D", kind: "line", bare: true }] });
  });
  it("writes on a colour in the ink that can be read", () => expect([inkOn("1F3864"), inkOn("FFEB84")]).toEqual(["FFFFFF", "1F2937"]));
});

describe("the numbers a person said", () => {
  const l = new Ledger(), [day, n] = [l.figure("2026-12-08", "day", "a day"), l.figure(1250, "int", "pieces")].map((x) => x.split("=")[0]);
  it("knows digits, Arabic digits, shares and small number words", () => {
    const s = new Spoken("أول خمسة، ٨٥٪، و1,200 قطعة");
    expect([5, 0.85, 85, 1200, 6].map((x) => s.has(x))).toEqual([true, true, true, true, false]);
    expect(s.value("1,200", l)).toBe(1200);
    expect(s.value("85%", l)).toBe(0.85);
  });
  it("reads a symbol as what it stands for", () => {
    const s = new Spoken("");
    expect(s.value(`[[${n}]]`, l)).toBe(1250);
    expect(s.value(day, l)).toEqual({ day: "2026-12-08" });
    expect(s.formula(`[Made]/[[${n}]]`, l)).toBe("[Made]/1250");
    expect(() => s.formula("[Made]/1250", l)).toThrow(Refused);
  });
});
