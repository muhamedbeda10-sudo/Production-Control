import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import * as XLSX from "xlsx";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { WorkbookRefused, readWorkbook } from "@/lib/server/workbook";
import { fileSeal, sealedFileRef } from "@/lib/server/importFiles";
import { readPlanWorkbook } from "@/lib/server/planImport";

const SHA = "a".repeat(64);

describe("readWorkbook — the one door for uploaded workbooks (SEC-1)", () => {
  it("reads a real workbook", async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["MO", 5]]), "S");
    const book = await readWorkbook(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    expect(book.SheetNames).toEqual(["S"]);
  });

  it("refuses a zip bomb before SheetJS opens it, with a sentence for the person", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", "<Types/>");
    zip.file("xl/worksheets/sheet1.xml", " ".repeat(90_000_000));
    const bomb = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 9 } });
    const t = Date.now();
    await expect(readWorkbook(bomb)).rejects.toBeInstanceOf(WorkbookRefused);
    expect(Date.now() - t).toBeLessThan(1500); // refused fast: SheetJS never inflated the 90 MB
  });
});

describe("readPlanWorkbook — one read, dates as the two reads gave them", () => {
  it("gives the AI's grid its dates and the parsers' grid its serials", async () => {
    const ws = XLSX.utils.aoa_to_sheet([["Due", new Date(Date.UTC(2026, 11, 9)), 46365, "MO-1"]]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "12-2026");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const book = await readPlanWorkbook(buf);
    const twoReads = XLSX.utils.sheet_to_json<unknown[]>(XLSX.read(new Uint8Array(buf), { cellDates: true }).Sheets["12-2026"], { header: 1, raw: true });
    expect(book?.sheets[0].grid[0]).toEqual(twoReads[0]);
    expect(book?.sheets[0].grid[0][1]).toBeInstanceOf(Date);
    expect(book?.sheets[0].grid[0][2]).toBe(46365);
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
