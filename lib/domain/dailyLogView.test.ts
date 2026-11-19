import { describe, expect, it } from "vitest";
import { filterLogRows, logRowsOf, type LogRow } from "./dailyLogView";

const row = (id: number, bom: string, mo: string | null): LogRow =>
  ({ id, date: "2026-11-08", dept: "Cut", bom, bomRaw: bom, mo, item: "TN", qty: 1, shift: null, source: "worklist", createdBy: null });

describe("filterLogRows", () => {
  const rows = [row(1, "14002E13M13", "PF01/MO/36536"), row(2, "14002E17M18", "PF01/MO/46207-001"), row(3, "14002E13M13", null)];
  it("searches the MO as well as the BOM, any case", () => {
    expect(filterLogRows(rows, { q: "36536" }).map((r) => r.id)).toEqual([1]);
    expect(filterLogRows(rows, { q: "pf01/mo/46207" }).map((r) => r.id)).toEqual([2]);
    expect(filterLogRows(rows, { q: "E13M13" }).map((r) => r.id)).toEqual([1, 3]);
  });
});

describe("the shift a row's pieces were made on", () => {
  const rows = [{ ...row(1, "B", "MO/1"), shift: "day" as const }, { ...row(2, "B", "MO/1"), shift: "night" as const }, row(3, "B", "MO/1")];
  it("keeps one shift's rows — a row with no shift is neither's", () => {
    expect(filterLogRows(rows, { shift: "night" }).map((r) => r.id)).toEqual([2]);
    expect(filterLogRows(rows, { shift: "day" }).map((r) => r.id)).toEqual([1]);
    expect(filterLogRows(rows, {}).map((r) => r.id)).toEqual([1, 2, 3]);
  });
  it("reads the ledger's code as a name, and nothing where the row carries none", () => {
    const entry = { id: 1, date: new Date("2026-11-09T00:00:00Z"), dept: "Welding", bom: "B", bomRaw: null, mo: "PF01/MO/1", item: "TN", qty: 7, source: "floor", createdBy: "Sara", createdAt: new Date() };
    expect(logRowsOf([{ ...entry, shift: "S11" }, { ...entry, shift: "S9" }, { ...entry, shift: null }, entry]).map((r) => r.shift)).toEqual(["night", "day", null, null]);
  });
});
