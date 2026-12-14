import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { managementReport, managementSheets } from "./managementReport";
import { previewGrid, previewSheets, shownNumber } from "./xlsxPreview";
import { workbookBytes } from "@/lib/excel/workbook";
import JSZip from "jszip";

// A report copy's preview is read off the file's own bytes (#784, ADR 0102): the Management report file made by its real
// builder reads back to the same rows and figures, its heads frozen as in Excel.

const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const rep = managementReport(ENG.computeAll({ ...inp, rd: 46364, shift: "Shift: Day + Night" }));
const sheets = managementSheets(rep, "2026-12-08", "now");
const made = await workbookBytes(sheets);
if (!made.ok) throw new Error(made.error);
const bytes = made.data;

describe("ADR 0102 (#784): the preview is the file", () => {
  it("lists the file's sheets in tab order with their size", async () => {
    const list = await previewSheets(bytes);
    expect(list.map((s) => s.name)).toEqual(["Summary", "Transformers", "LV Panels", "Meter Boxes"]);
    expect(list.every((s) => !s.hidden && s.rows > 0 && s.cols > 0)).toBe(true);
  });

  it("reads each line sheet back to its rows: the MOs, their figures and their heads", async () => {
    for (const s of sheets.slice(1)) {
      const g = (await previewGrid(bytes, s.name))!;
      const heads = Object.keys(s.rows[0]);
      const at = g.cells.findIndex((r) => r.some((c) => c?.v === "Status") && r.some((c) => c?.v === "MO"));
      expect(at, s.name).toBeGreaterThan(-1);
      expect(g.frozenRows, "the heads stay in view").toBe(at + 1);
      const col = (h: string) => g.cells[at].findIndex((c) => c?.v === h);
      const body = g.cells.slice(at + 1);
      expect(body).toHaveLength(s.rows.length);
      s.rows.forEach((row, i) => {
        expect(body[i][col("MO")]?.v ?? "", `${s.name} row ${i}`).toBe(String(row.MO ?? ""));
        expect(body[i][col("Planned")]?.v).toBe((row.Planned as number).toLocaleString("en"));
        const a = row.Achievement as number | null;
        if (a !== null) expect(body[i][col("Achievement")]?.v).toBe(`${(a * 100).toFixed(1)}%`); // the house style's 0.0%
      });
      expect(heads.every((h) => col(h) >= 0), "every column of the file").toBe(true);
    }
  });

  it("draws the title as one merged cell across the table, and pages the rows", async () => {
    const g = (await previewGrid(bytes, "Transformers"))!;
    expect(g.cells[0][0]?.v).toMatch(/^Management report/);
    expect(g.cells[0][0]?.cs).toBe(g.cells[0].length);
    expect(g.cells[0].slice(1).every((c) => c === null)).toBe(true);
    const page = (await previewGrid(bytes, "Transformers", 2, 3))!;
    expect(page.from).toBe(2);
    expect(page.cells).toHaveLength(3);
    expect(page.total).toBe(g.total);
    expect(await previewGrid(bytes, "No such sheet")).toBeNull();
  });

  it("draws a figure as its format does", () => {
    expect(shownNumber(0.856, "0%")).toBe("86%");
    expect(shownNumber(0.8567, "0.0%")).toBe("85.7%");
    expect(shownNumber(12345, "#,##0")).toBe("12,345");
    expect(shownNumber(46364, "yyyy-mm-dd")).toBe("2026-12-08");
    expect(shownNumber(0.1 + 0.2, "")).toBe("0.3");
    expect(shownNumber(46364.4, "yyyy-mm-dd hh:mm")).toBe("2026-12-08 09:36");
    expect(shownNumber(0.75, "h:mm")).toBe("18:00");
  });

  it("cuts a merge where the frozen rows end and marks the cells a merge from above covers", async () => {
    const zip = new JSZip();
    zip.file("xl/workbook.xml", `<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`);
    zip.file("xl/_rels/workbook.xml.rels", `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`);
    const row = (r: number) => `<row r="${r}"><c r="A${r}" t="inlineStr"><is><t>a${r}</t></is></c><c r="B${r}" t="inlineStr"><is><t>b${r}</t></is></c></row>`;
    zip.file("xl/worksheets/sheet1.xml", `<worksheet><sheetViews><sheetView><pane ySplit="2" state="frozen"/></sheetView></sheetViews><sheetData>${[1, 2, 3, 4].map(row).join("")}</sheetData><mergeCells><mergeCell ref="A2:A4"/></mergeCells></worksheet>`);
    const g = (await previewGrid(new Uint8Array(await zip.generateAsync({ type: "uint8array" })), "S"))!;
    expect(g.frozenRows).toBe(2);
    expect(g.cells.map((r) => r.map((c) => c && { v: c.v, rs: c.rs, up: c.up }))).toEqual([
      [{ v: "a1" }, { v: "b1" }],
      [{ v: "a2" }, { v: "b2" }],
      [{ v: "", rs: 2 }, { v: "b3" }],
      [{ v: "a2", up: true }, { v: "b4" }],
    ]);
  });
});
