import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { diffExcelLocks, takeExcelLock, type ExcelLock } from "./excelLock";

// The Excel lock (H5 S4): the report file of every recorded day of the repo fixture, part by part, must stay exactly as
// locked while its writer moves to the typed engine. A change to the file on purpose re-takes it
// (npx tsx scripts/tracking-number-lock.ts <inputs> --write <lock> --excel) in its own PR.
const path = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const LOCK: ExcelLock = JSON.parse(readFileSync(path("tests/fixtures/tracking/excel-lock/inputs-2026-12-09.json"), "utf8"));

describe("excel lock", () => {
  it("the repo fixture: the report file of every recorded day is as locked", async () => {
    const now = await takeExcelLock(readInputsFile(path("tests/fixtures/tracking/inputs-2026-12-09.json.gz")), readFileSync(path("data/tracking/report-template.xlsx")));
    expect(diffExcelLocks(LOCK, now)).toEqual([]);
  }, 180_000);

  it("a changed part shows by its day and name", () => {
    const a: ExcelLock = { days: [1], parts: { "1|xl/worksheets/sheet1.xml": "x", "1|xl/sharedStrings.xml": "y" } };
    expect(diffExcelLocks(a, { days: [1], parts: { "1|xl/worksheets/sheet1.xml": "x", "1|xl/sharedStrings.xml": "z" } })).toEqual(["1|xl/sharedStrings.xml"]);
    expect(diffExcelLocks(a, { days: [1], parts: { "1|xl/worksheets/sheet1.xml": "x" } })).toEqual(["1|xl/sharedStrings.xml: missing"]);
  });
});
