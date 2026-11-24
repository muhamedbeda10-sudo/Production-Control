import { describe, expect, it } from "vitest";
import type { AuditRow } from "./audit";
import {
  FLOOR_HISTORY_MAX_MOS, floorHistoryKeys, floorHistoryQuery, floorHistoryScope, floorHistoryTotals, floorPagePath, floorRecordFrom, floorRecords,
  type FloorHistoryScope, type FloorLedgerRow,
} from "./floorHistory";
import { LV_ITEM } from "./lv";
import { LV_PART_ITEMS, itemPerBox } from "./meterBox";

const scope: FloorHistoryScope = { line: "TR", dept: "Welding", item: "TN", mos: ["MO-1", "MO-2"] };

let nextId = 1;
function row(over: Partial<FloorLedgerRow> = {}): FloorLedgerRow {
  return {
    id: nextId++, createdAtISO: "2026-11-18T07:00:00.000Z", dayISO: "2026-11-17", shift: "S11", dept: "Welding", item: "TN", mo: "MO-1",
    qty: 5, by: "Ahmed", source: "floor", note: null, machine: null, ...over,
  };
}
function audit(over: Partial<AuditRow>): AuditRow {
  return { id: 1, atISO: "2026-11-18T09:00:00.000Z", table: "HandoverEntry", rowId: "1", action: "update", actorName: "Mona", via: null, subject: "MO-1", changed: [], before: null, after: null, ...over };
}

describe("floorHistoryScope — what a history may be asked for", () => {
  it("takes a transformer department's component over the line's orders, each named once", () => {
    expect(floorHistoryScope({ line: "TR", dept: "Welding", item: "TN", mos: [" MO-1 ", "MO-2", "MO-1", ""] })).toEqual(scope);
    expect(floorHistoryScope({ line: "TR", dept: "Cut", item: "CF", mos: ["MO-1"] })).toMatchObject({ dept: "Cut", item: "CF" });
  });

  it("takes a panel stage recorded on the Floor, on the panel or one of its parts", () => {
    expect(floorHistoryScope({ line: "LV", dept: "Bending", item: LV_ITEM, mos: ["LV-1"] })).toEqual({ line: "LV", dept: "Bending", item: LV_ITEM, mos: ["LV-1"] });
    expect(floorHistoryScope({ line: "LV", dept: "Painting", item: LV_PART_ITEMS[0], mos: ["LV-1"] })).not.toBeNull();
  });

  it("refuses what is no Floor line: another line's department or item, no order, too many, a name too long", () => {
    expect(floorHistoryScope({ line: "TR", dept: "Bending", item: "TN", mos: ["MO-1"] })).toBeNull();
    expect(floorHistoryScope({ line: "TR", dept: "Welding", item: LV_ITEM, mos: ["MO-1"] })).toBeNull();
    expect(floorHistoryScope({ line: "LV", dept: "Welding", item: LV_ITEM, mos: ["LV-1"] })).toBeNull();
    expect(floorHistoryScope({ line: "XX", dept: "Welding", item: "TN", mos: ["MO-1"] })).toBeNull();
    expect(floorHistoryScope({ line: "TR", dept: "Welding", item: "TN", mos: [] })).toBeNull();
    expect(floorHistoryScope({ line: "TR", dept: "Welding", item: "TN", mos: [null, 3] })).toBeNull();
    expect(floorHistoryScope({ line: "TR", dept: "Welding", item: "TN", mos: ["x".repeat(81)] })).toBeNull();
    expect(floorHistoryScope({ line: "TR", dept: "Welding", item: "TN", mos: Array.from({ length: FLOOR_HISTORY_MAX_MOS + 1 }, (_, i) => `MO-${i}`) })).toBeNull();
  });

  it("takes the transformers' Delivered — recorded on Floor → Delivered", () => {
    expect(floorHistoryScope({ line: "TR", dept: "Delivered", item: "TN", mos: ["MO-1"] })).toMatchObject({ dept: "Delivered" });
    expect(floorPagePath({ line: "TR", dept: "Delivered" })).toBe("/worklist/delivered");
  });

  it("takes the panels' Punching and a part's press — both recorded on Floor → LV Punching", () => {
    expect(floorHistoryScope({ line: "LV", dept: "Punching", item: LV_ITEM, mos: ["LV-1"] })).toMatchObject({ dept: "Punching" });
    expect(floorHistoryScope({ line: "LV", dept: "Pressing", item: "MB-BOX", mos: ["LV-1"] })).toMatchObject({ dept: "Pressing" });
    expect(floorPagePath({ line: "LV", dept: "Pressing" })).toBe("/worklist/punching");
  });

  it("reads back the address it writes", () => {
    const q = new URLSearchParams(floorHistoryQuery({ ...scope, mos: ["SF01/MO/1", "A B,C"] }));
    expect(floorHistoryScope({ line: q.get("line"), dept: q.get("dept"), item: q.get("item"), mos: q.getAll("mo") })).toEqual({ ...scope, mos: ["SF01/MO/1", "A B,C"] });
  });
});

describe("the page a history belongs to", () => {
  it("is the department's Floor page — the panels' Painting shares the transformers' route", () => {
    expect(floorPagePath({ line: "TR", dept: "Cut" })).toBe("/worklist/cut");
    expect(floorPagePath({ line: "TR", dept: "ShotBlast" })).toBe("/worklist/shotblast");
    expect(floorPagePath({ line: "TR", dept: "Painting" })).toBe("/worklist/painting");
    expect(floorPagePath({ line: "LV", dept: "Bending" })).toBe("/worklist/bending");
    expect(floorPagePath({ line: "LV", dept: "Painting" })).toBe("/worklist/painting");
    expect(floorPagePath({ line: "LV", dept: "Welding" })).toBeNull();
  });
});

describe("floorHistoryKeys — the ledger rows a line's figure is made of", () => {
  it("a transformer line: its component at its department", () => {
    expect(floorHistoryKeys(scope)).toEqual([["TN", "Welding", 1]]);
  });

  it("a panel's part: its own rows, and the whole unit's — each for as many pieces as a unit takes", () => {
    const part = LV_PART_ITEMS.find((p) => itemPerBox(p) > 1) ?? LV_PART_ITEMS[0];
    expect(floorHistoryKeys({ line: "LV", dept: "Bending", item: LV_ITEM })).toEqual([[LV_ITEM, "Bending", 1]]);
    expect(floorHistoryKeys({ line: "LV", dept: "Bending", item: part })).toEqual([[LV_ITEM, "Bending", itemPerBox(part)], [part, "Bending", 1]]);
  });
});

describe("floorRecords — the records a department made on a line", () => {
  it("lists the line's rows the newest first, with who typed each, the day and shift it counts on and where it was typed", () => {
    const rows = [
      row({ id: 1, createdAtISO: "2026-11-17T08:00:00.000Z", qty: 4, by: "Ahmed", shift: "S9", dayISO: "2026-11-17" }),
      row({ id: 2, createdAtISO: "2026-11-18T07:30:00.000Z", qty: 3, by: " Sara ", mo: "MO-2", source: "worklist", machine: "W-02", note: " ahead of MO-1 " }),
      row({ id: 3, createdAtISO: "2026-11-18T07:45:00.000Z", qty: -1, by: null, source: "floor", note: "floor correction: total 4 → 3" }),
    ];
    const out = floorRecords(scope, rows, []);
    expect(out.map((r) => r.id)).toEqual([3, 2, 1]);
    expect(out[0]).toMatchObject({ qty: -1, by: "", from: "Floor page", note: "floor correction: total 4 → 3", shift: "night", edited: null, removed: null });
    expect(out[1]).toMatchObject({ mo: "MO-2", qty: 3, by: "Sara", from: "Machine W-02", note: "ahead of MO-1" });
    expect(out[2]).toMatchObject({ atISO: "2026-11-17T08:00:00.000Z", dayISO: "2026-11-17", shift: "day", from: "Floor page" });
  });

  it("leaves out what is not the line's: another department, component or order, and a row on no order", () => {
    const out = floorRecords(scope, [row({ id: 1 }), row({ id: 2, dept: "Cut" }), row({ id: 3, item: "TC" }), row({ id: 4, mo: "MO-9" }), row({ id: 5, mo: null })], []);
    expect(out.map((r) => r.id)).toEqual([1]);
  });

  it("a whole unit's row on a panel part's line counts as many pieces as a unit takes, and says so", () => {
    const part = LV_PART_ITEMS.find((p) => itemPerBox(p) > 1);
    if (!part) return;
    const n = itemPerBox(part);
    const lv: FloorHistoryScope = { line: "LV", dept: "Bending", item: part, mos: ["LV-1"] };
    const out = floorRecords(lv, [
      row({ id: 1, dept: "Bending", item: LV_ITEM, mo: "LV-1", qty: 2, createdAtISO: "2026-11-18T07:00:00.000Z" }),
      row({ id: 2, dept: "Bending", item: part, mo: "LV-1", qty: 4, createdAtISO: "2026-11-18T08:00:00.000Z" }),
    ], []);
    expect(out.map((r) => [r.id, r.qty, r.note])).toEqual([[2, 4, ""], [1, 2 * n, `Typed on the whole unit's row — 2 × ${n} a unit`]]);
  });

  it("marks a record changed since it was typed with its last change — a note alone is no change", () => {
    const out = floorRecords(scope, [row({ id: 1, qty: 8 }), row({ id: 2, createdAtISO: "2026-11-18T06:00:00.000Z" })], [
      audit({ id: 10, rowId: "1", atISO: "2026-11-18T09:00:00.000Z", actorName: "Mona", changed: ["note", "qty"], before: { qty: 10, note: null }, after: { qty: 9, note: "1 taken back" } }),
      audit({ id: 11, rowId: "1", atISO: "2026-11-18T10:00:00.000Z", actorName: null, changed: ["qty"], before: { qty: 9 }, after: { qty: 8 } }),
      audit({ id: 12, rowId: "2", changed: ["note"], before: { note: null }, after: { note: "x" } }),
    ]);
    expect(out[0].edited).toEqual({ by: "Not named", atISO: "2026-11-18T10:00:00.000Z", what: "Qty 9 → 8" });
    expect(out[1].edited).toBeNull();
  });

  it("keeps a record deleted since, as it was, with who deleted it — but not one of another line, nor one put back", () => {
    const before = { id: 7, date: "2026-11-16T00:00:00", shift: "S9", dept: "Welding", item: "TN", mo: "MO-2", qty: 6, createdBy: "Ali", source: "floor", note: null, createdAt: "2026-11-16T12:00:00.12" };
    const out = floorRecords(scope, [row({ id: 1 }), row({ id: 8, createdAtISO: "2026-11-15T12:00:00.000Z" })], [
      audit({ id: 20, rowId: "7", action: "delete", actorName: "Mona", atISO: "2026-11-18T11:00:00.000Z", before }),
      audit({ id: 21, rowId: "9", action: "delete", before: { ...before, id: 9, dept: "Painting" } }),
      audit({ id: 22, rowId: "10", action: "delete", before: { ...before, id: 10, mo: "MO-9" } }),
      // row 8 was deleted and put back: it is in the Daily log again
      audit({ id: 23, rowId: "8", action: "delete", before: { ...before, id: 8 } }),
      audit({ id: 24, rowId: "7", table: "CloseoutEntry", action: "delete", before }),
    ]);
    expect(out.map((r) => r.id)).toEqual([1, 7, 8]);
    expect(out[1]).toMatchObject({ atISO: "2026-11-16T12:00:00.120Z", dayISO: "2026-11-16", shift: "day", mo: "MO-2", qty: 6, by: "Ali", removed: { by: "Mona", atISO: "2026-11-18T11:00:00.000Z" } });
    expect(out[2].removed).toBeNull();
  });
});

describe("floorRecords — the order of records typed in the same second", () => {
  it("reads a deleted record's time as the others are written, whatever fraction the log kept", () => {
    const before = { id: 7, date: "2026-11-18T00:00:00", dept: "Welding", item: "TN", mo: "MO-1", qty: 6, createdBy: "Ali", source: "floor" };
    const out = floorRecords(scope, [row({ id: 8, createdAtISO: "2026-11-18T07:00:02.510Z" }), row({ id: 6, createdAtISO: "2026-11-18T07:00:02.000Z" })], [
      audit({ rowId: "7", action: "delete", before: { ...before, createdAt: "2026-11-18T07:00:02.5" } }),
      // no time kept on the row: the deletion's own
      audit({ id: 2, rowId: "5", action: "delete", atISO: "2026-11-18T06:00:00.000Z", before: { ...before, id: 5 } }),
    ]);
    expect(out.map((r) => [r.id, r.atISO])).toEqual([[8, "2026-11-18T07:00:02.510Z"], [7, "2026-11-18T07:00:02.500Z"], [6, "2026-11-18T07:00:02.000Z"], [5, "2026-11-18T06:00:00.000Z"]]);
  });
});

describe("floorHistoryTotals", () => {
  it("adds up what stands — a deleted record left out — and who recorded how much, the most first", () => {
    const before = { id: 7, date: "2026-11-16T00:00:00", dept: "Welding", item: "TN", mo: "MO-1", qty: 50, createdBy: "Ali", source: "floor" };
    const records = floorRecords(scope, [row({ id: 1, qty: 5, by: "Ahmed" }), row({ id: 2, qty: 7, by: "Sara" }), row({ id: 3, qty: -2, by: "Ahmed" }), row({ id: 4, qty: 1, by: null })], [
      audit({ rowId: "7", action: "delete", before }),
    ]);
    expect(floorHistoryTotals(records)).toEqual({ pieces: 11, records: 4, people: [{ name: "Sara", pieces: 7 }, { name: "Ahmed", pieces: 3 }] });
    expect(floorHistoryTotals([])).toEqual({ pieces: 0, records: 0, people: [] });
  });
});

describe("floorRecordFrom — where a record was typed", () => {
  it("names the screen, or the machine it came off", () => {
    expect(floorRecordFrom("floor", null)).toBe("Floor page");
    expect(floorRecordFrom("tracker", null)).toBe("Plan Tracker");
    expect(floorRecordFrom("worklist", "L-01")).toBe("Machine L-01");
    expect(floorRecordFrom("something", null)).toBe("Something");
    expect(floorRecordFrom("", null)).toBe("—");
  });
});
