import { describe, expect, it } from "vitest";
import { odooTotalError, odooTrailNote, planOdooChange, type OdooRow } from "./odooClosed";

// The Closed (Odoo) figure typed on "Edit order": what it does to the order's
// Close-out log rows so the log's Done rows still add up to the figure.

const born = (id: number, qty: number, status = "MO to be close"): OdooRow => ({ id, qty, status, typed: false });
const typed = (id: number, qty: number): OdooRow => ({ id, qty, status: "Done", typed: true });

describe("planOdooChange — more closed", () => {
  it("plans nothing for an unchanged figure", () => {
    expect(planOdooChange([born(1, 5)], 3, 3)).toEqual([]);
  });

  it("ticks the waiting rows Done, the oldest first, and types only what no row holds", () => {
    const rows = [born(9, 4), born(3, 2), born(5, 6, "Done"), born(7, 3, "Cancelled")];
    // 6 closed (row 5) → 14: rows 3 (2) and 9 (4) close, 2 more are typed
    expect(planOdooChange(rows, 6, 14)).toEqual([{ kind: "close", id: 3 }, { kind: "close", id: 9 }, { kind: "add", qty: 2 }]);
  });

  it("a waiting row larger than what is left gives up only those pieces", () => {
    expect(planOdooChange([born(1, 10)], 0, 4)).toEqual([{ kind: "lower", id: 1, qty: 4, left: 6 }, { kind: "add", qty: 4 }]);
  });

  it("takes an earlier correction back before it touches a waiting row", () => {
    const rows = [born(1, 10, "Done"), typed(2, -3), born(4, 5)];
    // 7 closed → 9: the correction shrinks to -1, nothing else moves
    expect(planOdooChange(rows, 7, 9)).toEqual([{ kind: "setQty", id: 2, qty: -1 }]);
    // 7 closed → 12: the correction goes, then 2 of the waiting row
    expect(planOdooChange(rows, 7, 12)).toEqual([{ kind: "remove", id: 2 }, { kind: "lower", id: 4, qty: 2, left: 3 }, { kind: "add", qty: 2 }]);
  });

  it("types the whole rise when the log holds no row of the order", () => {
    expect(planOdooChange([], 0, 5)).toEqual([{ kind: "add", qty: 5 }]);
  });
});

describe("planOdooChange — fewer closed", () => {
  it("the rows typed on the tracker give the pieces up first, the newest first", () => {
    const rows = [typed(2, 3), typed(8, 4), born(1, 5, "Done")];
    expect(planOdooChange(rows, 12, 10)).toEqual([{ kind: "setQty", id: 8, qty: 2 }]);
    expect(planOdooChange(rows, 12, 6)).toEqual([{ kind: "remove", id: 8 }, { kind: "setQty", id: 2, qty: 1 }]);
  });

  it("writes the rest as a correction — the office's own Done rows are never touched", () => {
    const rows = [typed(2, 3), born(1, 5, "Done")];
    expect(planOdooChange(rows, 8, 2)).toEqual([{ kind: "remove", id: 2 }, { kind: "add", qty: -3 }]);
    // what the starting point (the baseline) holds is corrected the same way
    expect(planOdooChange([], 6, 0)).toEqual([{ kind: "add", qty: -6 }]);
  });

  it("works in thousandths, not in float dust", () => {
    expect(planOdooChange([typed(1, 0.3)], 0.3, 0.1)).toEqual([{ kind: "setQty", id: 1, qty: 0.1 }]);
  });
});

describe("odooTotalError", () => {
  it("refuses a negative, a fraction of a panel, and more than the order needs", () => {
    expect(odooTotalError("Tank", -1, 10, false)).toBe("Tank: the closed quantity must be a number, 0 or more.");
    expect(odooTotalError("Tank", Number.NaN, 10, false)).toBe("Tank: the closed quantity must be a number, 0 or more.");
    expect(odooTotalError("Panel", 2.5, 10, true)).toBe("Panel: enter a whole number.");
    expect(odooTotalError("Tank", 11, 10, false)).toBe("Tank: 11 closed is more than the 10 required — raise the Required quantity first.");
  });

  it("lets a valid total through — and any total where no quantity caps it", () => {
    expect(odooTotalError("Tank", 10, 10, false)).toBeNull();
    expect(odooTotalError("Tank", 0, 10, false)).toBeNull();
    expect(odooTotalError("Tank", 25, 0, false)).toBeNull();
  });
});

describe("odooTrailNote", () => {
  it("says who closed the row, or how many of its pieces were closed", () => {
    expect(odooTrailNote({ kind: "close", id: 1 }, "Sara")).toBe("Marked Done from the Plan Tracker's Edit order by Sara — closed on the ERP.");
    expect(odooTrailNote({ kind: "lower", id: 1, qty: 4, left: 6 }, null)).toBe("4 of its pieces were closed on the ERP from the Plan Tracker's Edit order: 10 → 6 still to close.");
  });
});
