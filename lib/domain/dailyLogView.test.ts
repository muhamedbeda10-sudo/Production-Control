import { describe, expect, it } from "vitest";
import { filterLogRows, logDeptLabel, logRowsOf, mergeLogRows, odooLogRows, type LogRow, type OdooClosing } from "./dailyLogView";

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

describe("Closed (Odoo) on the Daily log", () => {
  const closing = (o: Partial<OdooClosing>): OdooClosing => ({ id: 1, day: "2026-11-24", bom: "12011E16M13", mo: "PF01/MO/1", item: "TN", qty: 4, typed: false, by: "Sara", ...o });
  const floor = (id: number, date: string): LogRow => ({ id, date, dept: "Delivered", bom: "12011E16M13", bomRaw: null, mo: "PF01/MO/1", item: "TN", qty: 1, shift: null, source: "worklist", createdBy: null });

  it("lists a closing under its own department, never under a ledger row's id", () => {
    const [office, tracker] = odooLogRows([closing({ id: 7 }), closing({ id: 8, qty: -2, typed: true })]);
    expect(office).toMatchObject({ id: -7, closeoutId: 7, date: "2026-11-24", dept: "Closed", item: "TN", qty: 4, source: "closing", createdBy: "Sara" });
    expect(tracker).toMatchObject({ id: -8, closeoutId: 8, qty: -2, source: "plan tracker" });
    expect(logDeptLabel(office.dept)).toBe("Closed (Odoo)");
    expect(logDeptLabel("Welding")).toBe("Welding");
    // the log's own filters read it like any row
    expect(filterLogRows([office, floor(3, "2026-11-24")], { dept: "Closed" }).map((r) => r.id)).toEqual([-7]);
  });

  it("merges the closings into the floor's rows, the newest day first", () => {
    const ledger = [floor(9, "2026-11-25"), floor(8, "2026-11-24"), floor(7, "2026-11-22")];
    const closings = odooLogRows([closing({ id: 2, day: "2026-11-25" }), closing({ id: 1, day: "2026-11-23" }), closing({ id: 3, day: "2026-11-10" })]);
    expect(mergeLogRows(ledger, closings).map((r) => r.id)).toEqual([9, -2, 8, -1, 7, -3]);
    // the ledger stopped at the screen's limit: nothing older than its last day
    expect(mergeLogRows(ledger, closings, true).map((r) => r.id)).toEqual([9, -2, 8, -1, 7]);
    expect(mergeLogRows(ledger, [])).toEqual(ledger);
  });
});

