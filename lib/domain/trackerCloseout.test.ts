import { describe, expect, it } from "vitest";
import { withKeptClosings, closeoutClosedByLedger, closedTotals, isClosedSince } from "./trackerCloseout";

describe("Close-out closings by the closing they were born from", () => {
  it("sums any line's Done rows by the MO and item of the closing they were born from", () => {
    const ledgers = [{ id: 1, mo: "sf01/mo/1", item: "PNL" }, { id: 2, mo: null, item: "PNL" }];
    const closed = closeoutClosedByLedger([
      { ledgerId: 1, status: "Done", qty: 4 }, { ledgerId: 1, status: "Closed", qty: 2 }, { ledgerId: 1, status: "Pending", qty: 9 },
      { ledgerId: 2, status: "Done", qty: 5 }, // a closing with no MO is no order's
      { ledgerId: null, status: "Done", qty: 7 }, // a typed row is tied to nothing
    ], ledgers);
    expect(closed).toEqual(new Map([["SF01/MO/1", new Map([["PNL", 6]])]]));
  });
});

describe("the Closed column: the Delivered baseline plus the rows ticked Done since", () => {
  const since = new Date("2026-11-21T12:00:00Z");
  const ledgers = [{ id: 7, mo: "PF01/MO/1", item: "TN" }, { id: 8, mo: "PF01/MO/1", item: "TC" }];

  it("counts a row Done at or after the baseline, never one Done before it (that one is in the baseline)", () => {
    expect(isClosedSince({ doneAt: new Date("2026-11-21T12:00:00Z") }, since)).toBe(true);
    expect(isClosedSince({ doneAt: "2026-11-22T08:00:00Z" }, since)).toBe(true);
    expect(isClosedSince({ doneAt: new Date("2026-11-20T08:00:00Z") }, since)).toBe(false);
    // no Done time: by when the row was made
    expect(isClosedSince({ doneAt: null, createdAt: new Date("2026-11-19T00:00:00Z") }, since)).toBe(false);
    expect(isClosedSince({ doneAt: null, createdAt: new Date("2026-11-23T00:00:00Z") }, since)).toBe(true);
    // no baseline taken: every Done row counts
    expect(isClosedSince({ doneAt: new Date("2020-01-01") }, null)).toBe(true);
  });

  it("starts from the baseline and adds only the closings ticked Done since, uncapped", () => {
    const entries = [
      { ledgerId: 7, status: "Done", qty: 3, doneAt: new Date("2026-11-25") }, // after: added
      { ledgerId: 7, status: "Done", qty: 5, doneAt: new Date("2026-11-01") }, // before: already in the baseline
      { ledgerId: 7, status: "MO to be close", qty: 9, doneAt: null, createdAt: new Date("2026-11-25") }, // not closed yet
      { ledgerId: 8, status: "Done", qty: 2, doneAt: new Date("2026-11-22") },
    ];
    const baseline = [{ mo: "pf01/mo/1", item: "TN", qty: 10 }, { mo: "PF01/MO/2", item: "CB", qty: 4 }, { mo: "PF01/MO/3", item: "TN", qty: 0 }];
    const closed = closedTotals(entries, ledgers, since, baseline);
    expect(closed.get("PF01/MO/1")).toEqual(new Map([["TN", 13], ["TC", 2]]));
    expect(closed.get("PF01/MO/2")).toEqual(new Map([["CB", 4]]));
    expect(closed.has("PF01/MO/3")).toBe(false);
  });

  it("reads the baseline alone while nothing was closed since", () => {
    expect(closedTotals([], [], since, [{ mo: "PF01/MO/1", item: "TN", qty: 6 }]).get("PF01/MO/1")?.get("TN")).toBe(6);
  });
});

describe("withKeptClosings", () => {
  const row = (o: Partial<{ id: number; ledgerId: number | null; orderMo: string | null; orderItem: string | null }>) =>
    ({ id: 1, ledgerId: null, orderMo: null, orderItem: null, status: "Done", qty: 19, ...o });
  it("gives a kept row a stand-in closing on its order, so it is counted exactly", () => {
    const kept = withKeptClosings([row({ id: 7, orderMo: "PF01/MO/48646", orderItem: "CF" })], () => "12011E18M15");
    expect(kept.entries[0].ledgerId).toBe(-7);
    expect(kept.ledgers).toEqual([{ id: -7, mo: "PF01/MO/48646", bom: "12011E18M15", item: "CF" }]);
    expect(closeoutClosedByLedger(kept.entries, kept.ledgers).get("PF01/MO/48646")?.get("CF")).toBe(19);
  });
  it("leaves a linked row, and a row that names no order or item, as they are", () => {
    const rows = [row({ id: 1, ledgerId: 5, orderMo: "PF01/MO/1", orderItem: "TN" }), row({ id: 2 }), row({ id: 3, orderMo: "PF01/MO/1" })];
    const kept = withKeptClosings(rows);
    expect(kept.entries).toEqual(rows);
    expect(kept.ledgers).toEqual([]);
  });
});

describe("a Closed figure typed on the Plan Tracker's Edit order", () => {
  it("counts a typed row on its order, and a correction below zero — only one typed there", () => {
    const kept = withKeptClosings([
      { id: 5, ledgerId: null, orderMo: "PF01/MO/9", orderItem: "TN", status: "Done", qty: 6, source: "tracker" },
      { id: 6, ledgerId: null, orderMo: "PF01/MO/9", orderItem: "TN", status: "Done", qty: -2, source: "tracker" },
      // a quantity below zero on any other row is a typing slip, not a correction
      { id: 7, ledgerId: null, orderMo: "PF01/MO/9", orderItem: "TC", status: "Done", qty: -4, source: "manual" },
    ]);
    const closed = closedTotals(kept.entries, kept.ledgers, null, [{ mo: "PF01/MO/9", item: "TN", qty: 3 }]);
    expect(closed.get("PF01/MO/9")).toEqual(new Map([["TN", 7]]));
  });
});

