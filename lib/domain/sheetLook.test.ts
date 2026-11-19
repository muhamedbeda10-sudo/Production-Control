import { describe, expect, it } from "vitest";
import { lookColumnOf, lookNote, readLook, type SheetLook } from "./sheetLook";

const look: SheetLook = {
  from: "model.xlsx", titles: [{ row: 1, text: "Monthly plan", cell: { bold: true, size: 16 } }], headerRow: 3,
  columns: [
    { name: "SOI", width: 14, header: { fill: "FF203864", ink: "FFFFFFFF", bold: true }, body: { border: "thin" } },
    { name: "Qty", width: 9, header: { fill: "FF203864" }, body: { numFmt: "#,##0", align: "right" } },
  ],
  band: "FFF2F2F2", frozen: true, freezeColumns: 1, filter: true, rtl: true,
};

describe("the look of a model file", () => {
  it("reads back as it was kept, and drops what the writer does not know", () => {
    expect(readLook(JSON.parse(JSON.stringify(look)))).toEqual(look);
    const dirty = { ...look, headerRow: 99, band: "red", columns: [{ name: "A", width: -1, header: { fill: "nope", bold: "yes", size: 400 }, body: { align: "justify", script: "x" } }] };
    expect(readLook(dirty)).toMatchObject({ headerRow: 1, titles: [], columns: [{ name: "A", header: {}, body: {} }] });
    expect(readLook(dirty)).not.toHaveProperty("band");
    expect(readLook({ columns: [] })).toBeNull();
    expect(readLook("x")).toBeNull();
  });

  it("gives a sheet's column the model's column of the same heading, else the one in its place, else the last", () => {
    expect(lookColumnOf(look, " qty ", 0).name).toBe("Qty");
    expect(lookColumnOf(look, "BOM", 0).name).toBe("SOI");
    expect(lookColumnOf(look, "Extra", 7).name).toBe("Qty");
    expect(lookNote(look)).toBe('the look of "model.xlsx" — its headings, in order: SOI, Qty');
  });
});
