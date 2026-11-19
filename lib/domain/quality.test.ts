import { describe, it, expect } from "vitest";
import { returnsByWeek, returnsSummary } from "./quality";

describe("the pieces sent back", () => {
  it("counts what is open now, what was filed in the period, and the reasons", () => {
    const s = returnsSummary([
      { dateISO: "2026-10-05", qty: 2, reason: "Missing holes", status: "open", urgent: true },
      { dateISO: "2026-10-06", qty: 1, reason: "Missing holes", status: "resolved" },
      { dateISO: "2026-09-01", qty: 4, reason: "Bent", status: "open" },
      { dateISO: "2026-09-02", qty: 9, reason: "Old", status: "resolved" },
    ], "2026-10-01", "2026-10-31");
    expect(s.open).toEqual({ count: 2, qty: 6 });
    expect(s.filed).toEqual({ count: 2, qty: 3 });
    expect(s.openOnUrgent).toBe(1);
    expect(s.byReason).toEqual([{ reason: "Bent", qty: 4, count: 1 }, { reason: "Missing holes", qty: 3, count: 2 }]);
  });
});

describe("returns by week", () => {
  it("buckets the period's returns by the Saturday their week started", () => {
    const rows = [
      { dateISO: "2026-10-24", qty: 1, reason: "a", status: "open" }, // Saturday
      { dateISO: "2026-10-26", qty: 2, reason: "a", status: "open" }, // the Monday after
      { dateISO: "2026-10-20", qty: 5, reason: "b", status: "resolved" },
      { dateISO: "2026-09-01", qty: 9, reason: "c", status: "open" }, // before the period
    ];
    expect(returnsByWeek(rows, "2026-10-01", "2026-10-31")).toEqual([{ weekISO: "2026-10-17", qty: 5, count: 1 }, { weekISO: "2026-10-24", qty: 3, count: 2 }]);
  });
});
