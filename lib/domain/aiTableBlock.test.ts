import { describe, expect, it } from "vitest";
import { AI_TABLE_LIMITS, bandsOf, groupColorOf, isTableBlock, parseAiTable, tableSheet, type AiTableSpec } from "./aiTableBlock";

// A sheet in an answer: grouped columns under coloured bands, a frozen first
// column, figures summed into a Total row, tones and pills on cells — read
// off the model's JSON however it wrote it.

const tracker = {
  type: "table",
  title: "Plan tracker — October",
  totals: "Total",
  columns: [
    "BOM",
    { label: "Required", align: "end" },
    { label: "Core Frame", short: "CF", color: "Core Frame", columns: ["FAB", "WELD", "SHB"] },
    { label: "Tank", short: "TN", color: "TN", columns: ["FAB", "WELD", { label: "Close-out", unit: "pcs" }] },
  ],
  rows: [
    [{ v: "14002E13M13", pill: "6 MOs" }, 91, 4, 4, "—", 4, 4, { v: 4, tone: "ok" }],
    { cells: ["40008E14M13", 4, 4, 4, 4, 4, 4, 4], tone: "warn" },
  ],
};
const spec = (o: unknown) => parseAiTable(JSON.stringify(o)) as AiTableSpec;

describe("a table block", () => {
  it("reads nested groups into bands, the same stage name under two groups as two columns", () => {
    const t = spec(tracker);
    expect("error" in t).toBe(false);
    expect(t.groups.map((g) => [g.label, g.short, g.color])).toEqual([["Core Frame", "CF", "var(--prod-3)"], ["Tank", "TN", "var(--prod-1)"]]);
    expect(t.columns.map((c) => c.key)).toEqual(["BOM", "Required", "CF.FAB", "CF.WELD", "CF.SHB", "TN.FAB", "TN.WELD", "TN.Close-out"]);
    expect(t.columns[7]).toMatchObject({ label: "Close-out", unit: "pcs", group: 1 });
    expect(bandsOf(t)).toEqual([{ group: null, span: 2 }, { group: t.groups[0], span: 3 }, { group: t.groups[1], span: 3 }]);
    expect(t.title).toBe("Plan tracker — October");
    expect(t.dir).toBe("ltr");
    // more than six columns: the first stays in view unless told otherwise
    expect(t.frozen).toBe(true);
  });
  it("reads cells with their tone, pill and note, and a row's tone", () => {
    const t = spec(tracker);
    expect(t.rows[0].cells[0]).toEqual({ text: "14002E13M13", value: null, tone: null, pill: "6 MOs", note: null });
    expect(t.rows[0].cells[4]).toMatchObject({ text: "—", value: null });
    expect(t.rows[0].cells[7]).toMatchObject({ text: "4", value: 4, tone: "ok" });
    expect(t.rows[1].tone).toBe("warn");
    expect(spec({ ...tracker, rows: [[{ v: "late", tone: "red", note: "3 days" }]] }).rows[0].cells[0]).toMatchObject({ tone: "bad", note: "3 days" });
    // a pill alone, with no value of its own
    expect(spec({ ...tracker, rows: [[{ v: "U", pill: true }]] }).rows[0].cells[0]).toMatchObject({ text: "", pill: "U", value: null });
  });
  it("tells figures from names, lines them up and sums them into the Total row", () => {
    const t = spec(tracker);
    expect(t.numeric).toEqual([false, true, true, true, true, true, true, true]);
    expect(t.totals?.cells.map((c) => c.text)).toEqual(["Total", "95", "8", "8", "4", "8", "8", "8"]);
    expect(t.totals?.cells[1].value).toBe(95);
    // a column of codes that look like numbers is a column of names when its head says so
    const codes = spec({ type: "table", columns: [{ label: "MO", align: "start" }, "Qty"], rows: [["4471", "12 pcs"], ["4472", "1,000"]], totals: true });
    expect(codes.numeric).toEqual([false, true]);
    expect(codes.totals?.cells.map((c) => c.text)).toEqual(["Total", "1,012"]);
    // no numeric column: the label goes in the first
    expect(spec({ type: "table", columns: ["A", "B"], rows: [["x", "y"]], totals: true }).totals?.cells[0].text).toBe("Total");
    expect(spec({ type: "table", columns: ["A"], rows: [] , totals: true }).totals).toBeNull();
  });
  it("sums centred figures, and leaves a rating or a column told out of the Total row blank", () => {
    const c = (label: string) => ({ label, align: "center" });
    const t = spec({
      type: "table", totals: "الإجمالي",
      columns: ["القسم", c("KVA"), c("CF"), c("TC"), { label: "Share", total: false }, { label: "MO", total: true }],
      rows: [["Fabrication", 100, 28, 57, "40%", 2], ["Welding", 300, 80, "—", "60%", 3]],
    });
    // centred figures are figures: they sum, and still sit in the middle
    expect(t.numeric).toEqual([false, true, true, true, true, true]);
    expect(t.columns.map((col) => col.align)).toEqual([null, "center", "center", "center", null, null]);
    // KVA is a rating by its head, Share was told out, MO was told in
    expect(t.totals?.cells.map((cell) => cell.text)).toEqual(["الإجمالي", "", "108", "57", "", "5"]);
    // a centred column of words stays one of words
    expect(spec({ type: "table", totals: true, columns: ["A", c("Status")], rows: [["x", "late"]] }).numeric).toEqual([false, false]);
  });
  it("reads rows as objects by key or label, and groups named from a groups list", () => {
    const t = spec({
      type: "table",
      groups: [{ label: "Welding", color: "ok" }],
      columns: ["Dept", { label: "Done", group: 0 }, { label: "Plan", group: "Welding" }],
      rows: [{ Dept: "Cut", Done: 34, Plan: 40 }, { dept: "Paint", "Welding.Done": 12 }],
    });
    expect(t.groups).toEqual([{ label: "Welding", short: null, color: "var(--ok-fg)" }]);
    expect(t.columns.map((c) => [c.key, c.group])).toEqual([["Dept", null], ["Welding.Done", 0], ["Welding.Plan", 0]]);
    expect(t.rows[0].cells.map((c) => c.text)).toEqual(["Cut", "34", "40"]);
    expect(t.rows[1].cells.map((c) => c.text)).toEqual(["Paint", "12", ""]);
  });
  it("reads an Arabic table right to left", () => {
    expect(spec({ type: "table", columns: ["القسم", "الكمية"], rows: [["لحام", 3]] }).dir).toBe("rtl");
  });
  it("says what is wrong instead of drawing nonsense, and keeps within its limits", () => {
    expect(parseAiTable("{ not json")).toHaveProperty("error");
    expect(parseAiTable("[1]")).toHaveProperty("error");
    expect(parseAiTable(JSON.stringify({ type: "table", rows: [] }))).toHaveProperty("error", "A table needs its columns.");
    expect(parseAiTable(JSON.stringify({ type: "table", columns: ["A"] }))).toHaveProperty("error", "A table needs its rows.");
    expect(parseAiTable(JSON.stringify({ type: "table", columns: [{ label: "G", columns: [] }], rows: [] }))).toHaveProperty("error");
    expect(parseAiTable(JSON.stringify({ type: "table", columns: Array.from({ length: AI_TABLE_LIMITS.columns + 1 }, (_, i) => `c${i}`), rows: [] }))).toHaveProperty("error");
    const many = spec({ type: "table", columns: ["A"], rows: Array.from({ length: AI_TABLE_LIMITS.rows + 5 }, (_, i) => [i]) });
    expect(many.rows).toHaveLength(AI_TABLE_LIMITS.rows);
    expect(spec({ type: "table", columns: ["A"], rows: [["x".repeat(500)]] }).rows[0].cells[0].text).toHaveLength(AI_TABLE_LIMITS.text);
  });
  it("names a band's colour from a product, an item code, a tone or a slot", () => {
    expect(groupColorOf("Top Cover")).toBe("var(--prod-2)");
    expect(groupColorOf("tc")).toBe("var(--prod-2)");
    expect(groupColorOf("bad")).toBe("var(--bad-fg)");
    expect(groupColorOf(3)).toBe("var(--viz-3)");
    expect(groupColorOf("purple")).toBeNull();
    expect(groupColorOf("")).toBeNull();
  });
  it("exports a column under a group as 'Group · Label', with the Total row", () => {
    const { rows } = tableSheet(spec(tracker));
    expect(Object.keys(rows[0])).toEqual(["BOM", "Required", "CF · FAB", "CF · WELD", "CF · SHB", "TN · FAB", "TN · WELD", "TN · Close-out"]);
    expect(rows[0]).toMatchObject({ BOM: "14002E13M13 6 MOs", Required: 91, "CF · SHB": "—" });
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({ BOM: "Total", Required: 95 });
  });
  it("exports as it prints: its groups as bands in their colours, each head's own name, its tones, centred, the Total row", () => {
    const sheet = tableSheet(spec(tracker));
    expect(sheet.bands).toEqual([
      { label: "Core Frame", short: "CF", color: "#1baf7a", columns: ["CF · FAB", "CF · WELD", "CF · SHB"] },
      { label: "Tank", short: "TN", color: "#2a78d6", columns: ["TN · FAB", "TN · WELD", "TN · Close-out"] },
    ]);
    expect(sheet.heads).toMatchObject({ BOM: "BOM", "CF · FAB": "FAB", "TN · Close-out": "Close-out" });
    expect(sheet.marks).toEqual([{ row: 0, column: "TN · Close-out", tone: "ok" }, { row: 1, column: null, tone: "warn", bold: false }]);
    expect([sheet.centered, sheet.totalRow]).toEqual([true, true]);
    // a table with no groups, no tones and no totals carries none of them
    const plain = tableSheet(spec({ type: "table", columns: ["A", "B"], rows: [["x", 1]] }));
    expect([plain.bands, plain.marks, plain.totalRow]).toEqual([[], [], false]);
  });
  it("keeps two columns apart that a group's short name and a label would key alike", () => {
    const twins = spec({ type: "table", columns: [{ label: "One", short: "G", columns: ["FAB"] }, { label: "Two", short: "G", columns: ["FAB"] }], rows: [[1, 2]] });
    expect(tableSheet(twins).rows).toEqual([{ "G · FAB": 1, "G · FAB (2)": 2 }]);
  });
});

describe("isTableBlock", () => {
  const json = JSON.stringify({ type: "table", columns: ["A"], rows: [[1]] });
  it("draws a table block — and a table's JSON however the fence was labelled", () => {
    expect(isTableBlock("table", "{ broken")).toBe(true);
    expect(isTableBlock("json", json)).toBe(true);
    expect(isTableBlock("", json)).toBe(true);
    expect(isTableBlock("Table", json)).toBe(true);
  });
  it("leaves other code as code", () => {
    expect(isTableBlock("json", JSON.stringify({ type: "bar", data: [] }))).toBe(false);
    expect(isTableBlock("sql", json)).toBe(false);
    expect(isTableBlock("json", JSON.stringify({ type: "table" }))).toBe(false);
    expect(isTableBlock("json", "{ broken")).toBe(false);
  });
});
