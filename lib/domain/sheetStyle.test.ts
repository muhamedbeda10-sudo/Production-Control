import { describe, expect, it } from "vitest";
import { MARK_COLORS, SHEET_THEMES, columnLetter, isFigureFormat, markFormula, stylePlan, type StylePlan } from "./sheetStyle";

const rows = [
  { MO: "A", Year: 2026, Qty: 12000, Rate: 0.125, Status: "Late" },
  { MO: "B", Year: 2026, Qty: 3, Rate: 0.5, Status: "" },
];

const ok = (r: StylePlan | { error: string }): StylePlan => {
  if ("error" in r) throw new Error(r.error);
  return r;
};

describe("stylePlan", () => {
  it("is the house style when nothing is asked: green, banded, the columns' own formats", () => {
    const p = ok(stylePlan(rows));
    expect(p).toMatchObject({ title: null, subtitle: null, theme: SHEET_THEMES.green, banded: true, highlight: [], freezeColumns: 0 });
    expect([...p.formats]).toEqual([[3, "#,##0"], [4, "0.000"]]);
  });

  it("reads the columns by their headings, case and spaces aside, and puts the asked-for format over the column's own", () => {
    const p = ok(stylePlan(rows, {
      title: "Late orders", subtitle: "October", theme: "blue", banded: false,
      formats: [{ column: " rate ", format: "percent" }],
      highlight: [{ column: "status", when: "eq", text: " Late ", color: "red", row: true }, { column: "Qty", when: "between", value: 10, value2: 5, text: "ignored", color: "amber" }],
      colorScale: [{ column: "Rate", better: "lower" }], dataBars: ["qty", "Qty"], bold: ["MO"], freezeColumns: 9,
    }));
    expect(p.formats.get(4)).toBe("0.0%");
    expect(p).toMatchObject({ title: "Late orders", subtitle: "October", theme: SHEET_THEMES.blue, banded: false, dataBars: [3], bold: [1], freezeColumns: 3 });
    expect(p.highlight).toEqual([
      { column: 5, when: "eq", text: "Late", color: MARK_COLORS.red, row: true },
      { column: 3, when: "between", value: 10, value2: 5, color: MARK_COLORS.amber, row: false },
    ]);
    expect(p.colorScale).toEqual([{ column: 4, better: "lower" }]);
  });

  it("keeps a column of numbers numbers, whatever its Total row's label", () => {
    const p = ok(stylePlan([{ T: 2.5, Qty: 4 }, { T: 3, Qty: 1 }, { T: "Total", Qty: 5 }]));
    expect([...p.numeric]).toEqual([1, 2]);
    expect(p.formats.get(1)).toBe("0.0");
  });

  it("keeps a subtitle only under a title", () => {
    expect(ok(stylePlan(rows, { subtitle: "alone" })).subtitle).toBeNull();
  });

  it("refuses a column the sheet does not have, naming the ones it has, and a rule without what it compares with", () => {
    expect(stylePlan(rows, { bold: ["Weight"], dataBars: ["Kg"] })).toEqual({ error: expect.stringMatching(/no column "Kg", "Weight" — its columns are: MO, Year, Qty, Rate, Status/) });
    expect(stylePlan(rows, { highlight: [{ column: "Qty", when: "gt", text: "many", color: "red" }] })).toEqual({ error: expect.stringContaining("needs a number") });
    expect(stylePlan(rows, { highlight: [{ column: "Qty", when: "eq", color: "red" }] })).toEqual({ error: expect.stringContaining("a number (value) or a text (text)") });
    expect(stylePlan(rows, { highlight: [{ column: "Qty", when: "between", value: 1, color: "red" }] })).toEqual({ error: expect.stringContaining("value2") });
    expect(stylePlan(rows, { highlight: [{ column: "Status", when: "contains", color: "red" }] })).toEqual({ error: expect.stringContaining("needs a text") });
  });
});

describe("a model file's look in the plan", () => {
  const look = { from: "m.xlsx", titles: [], headerRow: 1, columns: [{ name: "Qty", header: {}, body: { numFmt: "#,##0.00" } }, { name: "MO", header: {}, body: { numFmt: "0.0" } }], band: "FFEEEEEE", frozen: true, freezeColumns: 2, filter: false };
  const rows = [{ MO: "A", Qty: 5 }, { MO: "B", Qty: 1200 }];

  it("gives a column of figures the model's number format, bands and freezes as the model does — what is asked for by name still wins", () => {
    const plan = stylePlan(rows, { look }) as StylePlan;
    // "MO" holds text here: the model's format for it is not a text's
    expect([...plan.formats]).toEqual([[2, "#,##0.00"]]);
    expect(plan).toMatchObject({ banded: true, freezeColumns: 2, look });
    expect((stylePlan(rows, { look: { ...look, band: undefined } }) as StylePlan).banded).toBe(false);
    const asked = stylePlan(rows, { look, formats: [{ column: "Qty", format: "integer" }], freezeColumns: 0, banded: false }) as StylePlan;
    expect([...asked.formats]).toEqual([[2, "#,##0"]]);
    expect(asked).toMatchObject({ banded: false, freezeColumns: 0 });
    expect((stylePlan(rows) as StylePlan).look).toBeNull();
    // a date's or a time's format never lands on a column of figures that falls in its place
    const dated = { ...look, columns: [{ name: "Day", header: {}, body: { numFmt: "dd/mm/yyyy" } }, { name: "x", header: {}, body: { numFmt: "[h]:mm" } }] };
    expect([...(stylePlan([{ Qty: 5, Hours: 2 }], { look: dated }) as StylePlan).formats]).toEqual([]);
    expect(["#,##0.00", "0.0%", '0.0"mm"', "[Red]0"].map(isFigureFormat)).toEqual([true, true, true, true]);
    expect(["dd/mm/yyyy", "h:mm", "@", "General"].map(isFigureFormat)).toEqual([false, false, false, false]);
  });
});

describe("markFormula", () => {
  it("tests numbers only as numbers, texts trimmed and quoted, the ends of a range either way round", () => {
    const f = (when: StylePlan["highlight"][number]["when"], value?: number | string, value2?: number) =>
      markFormula(typeof value === "string" ? { when, text: value } : { when, value, value2 }, "$C5");
    expect(f("gt", 10)).toBe("AND(ISNUMBER($C5),$C5>10)");
    expect(f("lte", -1.5)).toBe("AND(ISNUMBER($C5),$C5<=-1.5)");
    expect(f("between", 10, 5)).toBe("AND(ISNUMBER($C5),$C5>=5,$C5<=10)");
    expect(f("eq", 'Say "hi"')).toBe('TRIM($C5)="Say ""hi"""');
    // a number matches the figure and its text alike
    expect(f("eq", 100)).toBe('OR($C5=100,TRIM($C5)="100")');
    // an empty cell is not "not equal"
    expect(f("ne", 3)).toBe('AND(LEN(TRIM($C5))>0,$C5<>3,TRIM($C5)<>"3")');
    expect(f("ne", "3")).toBe('AND(LEN(TRIM($C5))>0,TRIM($C5)<>"3")');
    expect(f("contains", "late")).toBe('ISNUMBER(SEARCH("late",$C5))');
    // SEARCH's wildcards are looked for as they are
    expect(f("contains", "2*3?~")).toBe('ISNUMBER(SEARCH("2~*3~?~~",$C5))');
    expect(f("blank")).toBe("LEN(TRIM($C5))=0");
    expect(f("notBlank")).toBe("LEN(TRIM($C5))>0");
  });
});

describe("columnLetter", () => {
  it("names columns as Excel does", () => {
    expect([1, 26, 27, 52, 703].map(columnLetter)).toEqual(["A", "Z", "AA", "AZ", "AAA"]);
  });
});
