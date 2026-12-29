import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { FAST_ROWS, fastSheet } from "@/lib/domain/fastAction";
import { fillFastForm } from "./fastForm";

const FORM = readFileSync("data/forms/fast-action.xlsx");
const open = async (bytes: Uint8Array) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(bytes as unknown as ArrayBuffer); return wb.worksheets[0]; };
const NOTHING = { entries: [], extra: [], depts: [], ct: new Set<string>() };

describe("the Fast Action Meeting form", () => {
  it("has the sheet's rows in their order", async () => {
    const ws = await open(FORM);
    FAST_ROWS.forEach((r, i) => {
      expect([ws.getCell(`B${4 + i}`), ws.getCell(`C${4 + i}`), ws.getCell(`D${4 + i}`), ws.getCell(`E${4 + i}`)].map((c) => String(c.value).trim())).toEqual([r.section, r.centre, r.name, r.work]);
    });
  });
  it("takes the day, the figures as numbers and the words as typed, and keeps each cell's look", async () => {
    const typed = [["actual", "14"], ["production", `=1+1 <b> & "one"`], ["target", "35"]].map(([field, value]) => ({ day: "2026-12-28", row: "tx-laser", field, value }));
    const was = await open(FORM), ws = await open(await fillFastForm(FORM, "2026-12-28", fastSheet("2026-12-28", NOTHING, typed)));
    expect((ws.getCell("A4").value as Date).toISOString().slice(0, 10)).toBe("2026-12-28");
    expect([ws.getCell("F4").value, ws.getCell("G4").value, ws.getCell("J4").value, ws.getCell("G5").value, ws.getCell("G6").value]).toEqual([35, 14, `=1+1 <b> & "one"`, "-", null]);
    for (const at of ["A4", "G4", "I6", "J4", "N25"]) expect(ws.getCell(at).style, at).toEqual(was.getCell(at).style);
  });
});
