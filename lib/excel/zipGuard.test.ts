import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { xlsxOf } from "@/tests/xlsxOf";
import { WORKBOOK_LIMITS, zipBombCheck, type ZipLimits } from "./zipGuard";

const zipOf = async (entries: Record<string, string | Uint8Array>) => {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(entries)) zip.file(name, data);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 9 } });
};
const small: ZipLimits = { maxUncompressed: 1_000_000, maxEntries: 20, maxRatio: 150, ratioFrom: 100_000 };

describe("zipBombCheck (SEC-1)", () => {
  it("lets a real workbook through", async () => {
    expect(await zipBombCheck(await xlsxOf({ "12-2026": [["MO", "Qty"], ["MO-1", 5]] }))).toBeNull();
  });

  it("lets the app's own report template through (34 MB inflated, 70:1 at its densest)", async () => {
    expect(await zipBombCheck(new Uint8Array(readFileSync("data/tracking/report-template.xlsx")))).toBeNull();
  });

  it("passes what is not a zip (the reader refuses it as no .xlsx)", async () => {
    expect(await zipBombCheck(new TextEncoder().encode("MO,Qty\nMO-1,5\n"))).toBeNull();
  });

  it("refuses a sheet of padding that inflates past the cap", async () => {
    const bomb = await zipOf({ "[Content_Types].xml": "<Types/>", "xl/worksheets/sheet1.xml": " ".repeat(90_000_000) });
    expect(bomb.length).toBeLessThan(200_000);
    expect(await zipBombCheck(bomb)).toMatch(/opens to more than the app reads/);
  });

  it("counts what really inflates, not the sizes the file claims", async () => {
    const bomb = await zipOf({ "xl/worksheets/sheet1.xml": "x".repeat(3_000_000) });
    // claim 10 bytes in every size field (central directory and local header)
    const v = new DataView(bomb.buffer, bomb.byteOffset, bomb.byteLength);
    for (let i = 0; i + 4 <= bomb.length; i++) {
      if (v.getUint32(i, true) === 0x02014b50) v.setUint32(i + 24, 10, true);
      if (v.getUint32(i, true) === 0x04034b50) v.setUint32(i + 22, 10, true);
    }
    expect(await zipBombCheck(bomb, { ...small, maxRatio: 1e9 })).toMatch(/opens to more/);
  });

  it("refuses an entry whose two headers name different methods (one reader would inflate what the other counts as stored)", async () => {
    const bomb = await zipOf({ "xl/worksheets/sheet1.xml": "x".repeat(3_000_000) });
    const v = new DataView(bomb.buffer, bomb.byteOffset, bomb.byteLength);
    for (let i = 0; i + 4 <= bomb.length; i++) {
      if (v.getUint32(i, true) === 0x04034b50) { v.setUint16(i + 8, 0, true); v.setUint32(i + 18, 10, true); }
    }
    expect(await zipBombCheck(bomb, small)).toMatch(/damaged or not an Excel file/);
  });

  it("refuses one entry far denser than any real sheet", async () => {
    const dense = await zipOf({ "xl/worksheets/sheet1.xml": "a".repeat(500_000) });
    expect(await zipBombCheck(dense, small)).toMatch(/opens to more/);
    expect(await zipBombCheck(dense, { ...small, maxRatio: 1e9 })).toBeNull();
  });

  it("refuses too many entries, and a zip inside the zip", async () => {
    const many = await zipOf(Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`e${i}.xml`, "<x/>"])));
    expect(await zipBombCheck(many, small)).toMatch(/opens to more/);
    expect(await zipBombCheck(await zipOf({ "Index.zip": new Uint8Array(10) }), small)).toMatch(/opens to more/);
  });

  it("refuses a cut or damaged zip", async () => {
    const ok = await zipOf({ "a.xml": "<a/>".repeat(1000) });
    expect(await zipBombCheck(ok.subarray(0, 40), small)).toMatch(/damaged or not an Excel file/);
  });

  it("keeps the caps a plan or a report needs", () => {
    expect(WORKBOOK_LIMITS.maxUncompressed).toBeGreaterThanOrEqual(40_000_000);
    expect(WORKBOOK_LIMITS.maxRatio).toBeGreaterThan(70);
  });
});
