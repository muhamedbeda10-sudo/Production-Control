import { describe, expect, it } from "vitest";
import {
  AI_STORE_LIMITS, cleanColumnLabel, cleanColumns, cleanRowValues, cleanStoreName, cleanValue, columnKey, columnNamed, filterStoreRows,
  rowByLabel, rowsWord, storeCellText, storeColumnsOf, storeRowDataOf, storeTotals, storesText, type StoreColumn,
} from "./aiStores";

const COLS: StoreColumn[] = [
  { key: "bom", label: "BOM", type: "text", required: true },
  { key: "qty", label: "Qty", type: "number" },
  { key: "made_on", label: "Made on", type: "date" },
  { key: "taken", label: "Taken", type: "bool" },
];

describe("columns", () => {
  it("keys a label as a slug, Arabic kept", () => {
    expect(columnKey("Made on")).toBe("made_on");
    expect(columnKey("  Qty (pcs) ")).toBe("qty_pcs");
    expect(columnKey("الكمية")).toBe("الكمية");
    expect(columnKey("!!")).toBe("col");
  });

  it("keys new columns apart from the ones there and the ones once used", () => {
    const r = cleanColumns([{ label: "Qty!", type: "number" }, { label: "Note" }], [COLS[1]], ["note"]);
    expect(r).toEqual({ columns: [{ key: "qty_2", label: "Qty!", type: "number" }, { key: "note_2", label: "Note", type: "text" }] });
  });

  it("refuses a nameless, doubled or unknown-typed column, and too many", () => {
    expect(cleanColumns([{ label: " " }])).toHaveProperty("error");
    expect(cleanColumns([{ label: "A" }, { label: "a" }])).toHaveProperty("error");
    expect(cleanColumns([{ label: "A", type: "money" }])).toHaveProperty("error");
    expect(cleanColumns(Array.from({ length: AI_STORE_LIMITS.columns + 1 }, (_, i) => ({ label: `c${i}` })))).toHaveProperty("error");
  });

  it("checks a column's name, renaming one in place", () => {
    expect(cleanColumnLabel("  Made   on ", COLS, "made_on")).toEqual({ label: "Made on" });
    expect(cleanColumnLabel("qty", COLS, "made_on")).toEqual({ error: 'There is a column "qty" already.' });
    expect(cleanColumnLabel("x".repeat(AI_STORE_LIMITS.label + 1), COLS)).toHaveProperty("error");
    expect(rowsWord(1)).toBe("1 row");
    expect(rowsWord(3)).toBe("3 rows");
  });

  it("reads kept columns and rows back safely", () => {
    expect(storeColumnsOf([{ key: "a", label: "A", type: "text" }, { key: "b", label: "B", type: "weird" }, null])).toEqual([{ key: "a", label: "A", type: "text" }]);
    expect(storeColumnsOf("x")).toEqual([]);
    expect(storeRowDataOf({ a: 1, b: "x", c: { no: 1 }, d: null })).toEqual({ a: 1, b: "x", d: null });
    expect(storeRowDataOf([1])).toEqual({});
  });

  it("finds a column by key, label or a label's slug", () => {
    expect(columnNamed(COLS, "made_on")?.key).toBe("made_on");
    expect(columnNamed(COLS, "MADE ON")?.key).toBe("made_on");
    expect(columnNamed(COLS, "nope")).toBeUndefined();
  });

  it("names a store", () => {
    expect(cleanStoreName("  Fab   surplus ")).toEqual({ name: "Fab surplus" });
    expect(cleanStoreName("")).toHaveProperty("error");
    expect(cleanStoreName("x".repeat(AI_STORE_LIMITS.name + 1))).toHaveProperty("error");
  });
});

describe("values", () => {
  it("keeps each type as its column says", () => {
    expect(cleanValue(COLS[1], "1,250.5")).toEqual({ value: 1250.5 });
    expect(cleanValue(COLS[1], "ten")).toHaveProperty("error");
    expect(cleanValue(COLS[1], "3,4")).toHaveProperty("error");
    expect(cleanValue(COLS[2], "2026-11-09")).toEqual({ value: "2026-11-09" });
    expect(cleanValue(COLS[2], "2026-02-30")).toHaveProperty("error");
    expect(cleanValue(COLS[3], "yes")).toEqual({ value: true });
    expect(cleanValue(COLS[3], "لا")).toEqual({ value: false });
    expect(cleanValue(COLS[3], "maybe")).toHaveProperty("error");
    expect(cleanValue(COLS[0], "  ")).toEqual({ value: null });
    expect(cleanValue(COLS[0], "x".repeat(AI_STORE_LIMITS.text + 1))).toHaveProperty("error");
  });

  it("checks a new row whole and a change in part", () => {
    expect(cleanRowValues(COLS, { BOM: "TK-100", qty: "3" })).toEqual({ data: { bom: "TK-100", qty: 3 } });
    expect(cleanRowValues(COLS, { qty: "3" })).toEqual({ error: "\"BOM\" is required." });
    expect(cleanRowValues(COLS, { colour: "red" })).toHaveProperty("error");
    expect(cleanRowValues(COLS, { BOM: "" }, { partial: true })).toHaveProperty("error");
    expect(cleanRowValues(COLS, { qty: "" }, { partial: true })).toEqual({ data: { qty: null } });
  });
});

describe("reading rows", () => {
  const rows = [
    { id: 1, data: { bom: "TK-100", qty: 3, made_on: "2026-11-01", taken: false } },
    { id: 2, data: { bom: "TK-200", qty: 10, made_on: "2026-11-05", taken: true } },
    { id: 3, data: { bom: "CF-50", qty: null, made_on: null, taken: false } },
  ];

  it("filters by every condition", () => {
    const f = (filters: Parameters<typeof filterStoreRows>[2]) => {
      const r = filterStoreRows(COLS, rows, filters);
      return "error" in r ? r : r.rows.map((x) => x.id);
    };
    expect(f([{ column: "BOM", op: "contains", value: "tk" }])).toEqual([1, 2]);
    expect(f([{ column: "bom", op: "eq", value: "tk-100" }])).toEqual([1]);
    expect(f([{ column: "Qty", op: "gte", value: "3" }, { column: "taken", op: "eq", value: "no" }])).toEqual([1]);
    expect(f([{ column: "Qty", op: "empty" }])).toEqual([3]);
    expect(f([{ column: "made on", op: "lt", value: "2026-11-03" }])).toEqual([1]);
    expect(f([{ column: "Qty", op: "ne", value: "3" }])).toEqual([2, 3]);
    expect(f([{ column: "nope", op: "eq", value: "1" }])).toHaveProperty("error");
    expect(f([{ column: "Qty", op: "gt", value: "lots" }])).toHaveProperty("error");
  });

  it("sorts with the empty ones last, either way", () => {
    const up = filterStoreRows(COLS, rows, [], { column: "qty" });
    const down = filterStoreRows(COLS, rows, [], { column: "qty", desc: true });
    expect("rows" in up && up.rows.map((r) => r.id)).toEqual([1, 2, 3]);
    expect("rows" in down && down.rows.map((r) => r.id)).toEqual([2, 1, 3]);
  });

  it("totals the number columns and shows rows by label", () => {
    expect(storeTotals(COLS, rows)).toEqual({ Qty: 13 });
    expect(rowByLabel(COLS, rows[2])).toEqual({ id: 3, BOM: "CF-50", Qty: null, "Made on": null, Taken: false });
    expect(storeCellText(COLS[3], true)).toBe("Yes");
    expect(storeCellText(COLS[1], 1250.5)).toBe("1,250.5");
    expect(storeCellText(COLS[0], null)).toBe("");
  });
});

describe("the assistant's prompt", () => {
  it("lists definitions and rules, never rows, within its room", () => {
    const text = storesText([{ id: 4, name: "Fab surplus", about: "Extra units", rules: "When one is taken,\ntake it off.", columns: COLS }]);
    expect(text).toContain('#4 "Fab surplus" — Extra units');
    expect(text).toContain("BOM [bom: text, required]");
    expect(text).toContain("rules: When one is taken, / take it off.");
    expect(storesText([])).toBe("");
    const many = storesText(Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: `S${i}`, about: "x".repeat(80), rules: "", columns: COLS })), 300);
    expect(many).toMatch(/more stores? — list_ai_stores/);
  });
});
