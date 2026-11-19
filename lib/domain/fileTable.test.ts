import { describe, expect, it } from "vitest";
import { FILE_TABLE_LIMITS, fileTable, fileTableValue, fileTablesNote, fileTablesSql } from "./fileTable";

describe("an attached sheet as a table a query reads", () => {
  it("names its columns by the header row, keeps each row's place in the sheet, and drops the empty rows", () => {
    const t = fileTable(102, [["Report"], ["SOI", "Qty", "", "SOI"], ["S-1", "4", "", "x"], ["", "", "", ""], ["S-2", "1,200", "", "y"]], 2);
    expect(t).toEqual({ name: "file_102", columns: ["SOI", "Qty", "SOI (2)"], rows: [["S-1", "4", "x"], ["S-2", "1,200", "y"]], sheetRows: [3, 5] });
  });

  it("keeps the rows and their places in step when a row holds only what cleaning takes out", () => {
    const t = fileTable(3, [["A"], ["\u0001"], ["x"]]);
    expect(t).toMatchObject({ rows: [["x"]], sheetRows: [3] });
  });

  it("keeps its names apart from the row column and within the database's length", () => {
    const t = fileTable(1, [["sheet_row", "م".repeat(40)], ["a", "b"]]);
    if ("error" in t) throw new Error(t.error);
    expect(t.columns[0]).toBe("sheet_row (2)");
    expect(new TextEncoder().encode(t.columns[1]).length).toBeLessThanOrEqual(63);
  });

  it("refuses a sheet with no header on that row, or past its limits", () => {
    expect(fileTable(5, [["", ""], ["a", "b"]])).toEqual({ error: expect.stringContaining("Row 1 of file #5 names no columns") });
    const big = [["A"], ...Array.from({ length: FILE_TABLE_LIMITS.rows + 1 }, (_, i) => [String(i)])];
    expect(fileTable(5, big)).toEqual({ error: expect.stringContaining("at most 20,000") });
  });

  it("goes to the database as a value the query's head turns back into rows — a quote in a heading cannot end its name", () => {
    const t = fileTable(7, [['Q"ty', "BOM"], ["1", "B-1"]]);
    if ("error" in t) throw new Error(t.error);
    expect(fileTablesSql([t])).toBe('WITH "file_7" AS MATERIALIZED (SELECT (r->>2)::int AS "sheet_row", r->>0 AS "Q""ty", r->>1 AS "BOM" FROM jsonb_array_elements($1::jsonb) AS t(r))\n');
    expect(fileTableValue(t)).toBe('[["1","B-1",2]]');
    expect(fileTablesSql([])).toBe("");
    expect(fileTablesNote([t])).toBe('"file_7" (1 rows): "sheet_row", "Q"ty", "BOM"');
  });
});
