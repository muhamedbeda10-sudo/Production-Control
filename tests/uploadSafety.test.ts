import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { xlsxOf } from "./xlsxOf";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { WorkbookRefused, gridOf, readWorkbook } from "@/lib/server/workbook";
import { fileSeal, sealedFileRef } from "@/lib/server/importFiles";
import { readPlanWorkbook } from "@/lib/server/planImport";

const SHA = "a".repeat(64);

describe("readWorkbook — the one door for uploaded workbooks (SEC-1)", () => {
  it("reads a real workbook", async () => {
    const book = await readWorkbook(await xlsxOf({ S: [["MO", 5]], T: [] }));
    expect(book.names).toEqual(["S", "T"]);
    expect(gridOf(book, "S")).toEqual([["MO", 5]]);
  });

  it("refuses what is no .xlsx (a legacy .xls, a CSV) with how to save it again", async () => {
    await expect(readWorkbook(new TextEncoder().encode("MO,Qty\nMO-1,5\n"))).rejects.toThrow(/save it as "Excel Workbook \(\.xlsx\)"/);
    await expect(readWorkbook(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))).rejects.toBeInstanceOf(WorkbookRefused);
  });

  it("refuses a zip bomb before ExcelJS opens it, with a sentence for the person", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", "<Types/>");
    zip.file("xl/worksheets/sheet1.xml", " ".repeat(90_000_000));
    const bomb = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 9 } });
    const t = Date.now();
    await expect(readWorkbook(bomb)).rejects.toBeInstanceOf(WorkbookRefused);
    expect(Date.now() - t).toBeLessThan(1500); // refused fast: ExcelJS never inflated the 90 MB
  });
});

describe("readPlanWorkbook — one read, dates as the two reads gave them", () => {
  it("gives the AI's grid its dates and the parsers' grid its serials", async () => {
    const due = new Date(Date.UTC(2026, 11, 9));
    const book = await readPlanWorkbook((await xlsxOf({ "12-2026": [["Due", due, 46365, "MO-1"]] })).buffer);
    expect(book?.sheets[0].grid[0]).toEqual(["Due", due, 46365, "MO-1"]);
    expect(book?.sheets[0].grid[0][1]).toBeInstanceOf(Date);
    expect(book?.sheets[0].grid[0][2]).toBe(46365);
  });
});

describe("gridOf — a sheet's cells as the importers read them", () => {
  it("from A1, blank rows kept, every row as wide as the widest; formulas by their result, rich text as text, merged cells once", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("S");
    ws.getCell("B3").value = { formula: "1+1", result: 2 };
    ws.getCell("C3").value = { richText: [{ text: "MO" }, { text: "-1" }] };
    ws.getCell("A5").value = new Date(Date.UTC(2026, 11, 9));
    ws.getCell("B5").value = { text: "link", hyperlink: "https://example.com" };
    ws.getCell("C5").value = { error: "#N/A" } as never;
    ws.getCell("A6").value = "wide";
    ws.mergeCells("A6:B6");
    const book = await readWorkbook(new Uint8Array(await wb.xlsx.writeBuffer()));
    expect(gridOf(book, "S")).toEqual([
      [null, null, null],
      [null, null, null],
      [null, 2, "MO-1"],
      [null, null, null],
      [46365, "link", null],
      ["wide", null, null],
    ]);
    expect(gridOf(book, "S", true)[4][0]).toEqual(new Date(Date.UTC(2026, 11, 9)));
    expect(gridOf(book, "missing")).toEqual([]);
  });
});

describe("sealedFileRef — a file's hash is the server's word, not the browser's (SEC-10)", () => {
  it("takes a hash the server sealed for this person", () => {
    expect(sealedFileRef({ sha256: SHA, seal: fileSeal(SHA, 7), name: "p.xlsx", size: 10 }, 7)).toMatchObject({ sha256: SHA, name: "p.xlsx" });
  });

  it("drops a made-up hash, a missing seal, and a seal made for someone else", () => {
    expect(sealedFileRef({ sha256: SHA, name: "p.xlsx" }, 7)).toBeNull();
    expect(sealedFileRef({ sha256: SHA, seal: "b".repeat(64) }, 7)).toBeNull();
    expect(sealedFileRef({ sha256: SHA, seal: fileSeal(SHA, 8) }, 7)).toBeNull();
    expect(sealedFileRef({ sha256: "c".repeat(64), seal: fileSeal(SHA, 7) }, 7)).toBeNull();
  });
});
