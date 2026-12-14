import { describe, expect, it } from "vitest";
import { allocatedDue, atRiskOf, dueDays, kitReadinessOf, lineDeliveryOf, onTimeByQty, overdueOf, receivedKey } from "./deliveryKpis";
import type { OrderFigures } from "./engine";

const order = (o: Partial<OrderFigures>): OrderFigures => ({
  key: o.mo ?? "k", tab: "TX", mo: "", rank: 0, plannedQty: 10, done: 0, remaining: 10, status: "In Progress", planStatus: "",
  dueDay: null, projectedFinish: "", atRisk: false, deliveredToDate: 0, ...o,
} as OrderFigures);

describe("on-time internal delivery by quantity (brief part 13 acceptance)", () => {
  it("two lines of 5 receiving 7 and 3 on time read 80 % with one line fully covered", () => {
    const r = onTimeByQty([{ mo: "A", due: "2026-12-01", qtyDue: 5, receivedByDue: 7 }, { mo: "B", due: "2026-12-02", qtyDue: 5, receivedByDue: 3 }]);
    expect(r).toMatchObject({ qtyDue: 10, onTime: 8, pct: 0.8, lines: 2, covered: 1 });
  });
  it("nothing due is Not applicable (null), a line with no receipt source is unassessed", () => {
    expect(onTimeByQty([]).pct).toBeNull();
    expect(onTimeByQty([{ mo: "A", due: "2026-12-01", qtyDue: 4, receivedByDue: null }])).toMatchObject({ pct: null, unassessed: 4 });
  });
});

describe("overdue, at risk and kit readiness read the engine's orders", () => {
  it("overdue = Delayed balance with the oldest due day", () => {
    const r = overdueOf([order({ mo: "A", status: "Delayed", remaining: 3, dueDay: 46000 }), order({ mo: "B", status: "Delayed", remaining: 2, dueDay: 45990 }), order({ mo: "C" })]);
    expect(r).toMatchObject({ qty: 5, mos: 2 });
    expect(r.oldestDue).not.toBeNull();
  });
  it("at risk = the engine's at-risk balance; open orders with no due day or projection are unassessed", () => {
    const r = atRiskOf([order({ mo: "A", atRisk: true, remaining: 4, dueDay: 1, projectedFinish: 2 }), order({ mo: "B", remaining: 6 }), order({ mo: "C", remaining: 1, dueDay: 5, projectedFinish: 4 })]);
    expect(r).toMatchObject({ qty: 4, mos: 1, unassessed: 6, unassessedMos: 1 });
  });
  it("kit readiness caps each order at its balance due and counts transferred kits once", () => {
    const r = kitReadinessOf([
      order({ mo: "A", plannedQty: 10, done: 8, deliveredToDate: 5, remaining: 2, dueDay: 10 }), // due 5, free 3
      order({ mo: "B", plannedQty: 4, done: 4, deliveredToDate: 0, remaining: 0, dueDay: 10 }), // made in full, not transferred: ready
      order({ mo: "C", plannedQty: 6, done: 1, remaining: 5, dueDay: 30 }), // outside the window
    ], "TR", 9, 12);
    expect(r).toEqual({ need: 9, ready: 7, pct: 7 / 9, orders: 2 });
  });
  it("LV and MB have no receipt source: on-time is null, never their progress", () => {
    const lines = lineDeliveryOf([order({ tab: "LV" as OrderFigures["tab"], mo: "L1" })], { periodFrom: 0, today: 10, riskTo: 13, due: [], received: new Map() });
    expect(lines.find((l) => l.line === "LV")!.onTime).toBeNull();
    expect(lines.find((l) => l.line === "TR")!.onTime).toMatchObject({ pct: null, qtyDue: 0 });
  });
});

describe("weekly due lines meet the receipts once, oldest day first", () => {
  const lines = [
    { mo: "M1", component: "Tank", day: 5, qty: 4 }, // before the period: takes the first receipts
    { mo: "M1", component: "Tank", day: 12, qty: 5 },
    { mo: "M1", component: "Tank", day: 14, qty: 5 },
    { mo: "M1", component: "Core", day: 12, qty: 3 },
    { mo: "M1", component: "Tank", day: 20, qty: 9 }, // not yet due
  ];
  it("a line gets the receipts through its day less what the lines before it hold", () => {
    const received = new Map([[receivedKey(12, "M1", "Tank"), 7], [receivedKey(14, "M1", "Tank"), 20], [receivedKey(12, "M1", "Core"), 3]]);
    const due = allocatedDue(lines, received, 10, 18);
    expect(due.map((d) => [d.due.length > 0, d.qtyDue, d.receivedByDue])).toEqual([[true, 5, 3], [true, 5, 5], [true, 3, 3]]);
    expect(onTimeByQty(due)).toMatchObject({ qtyDue: 13, onTime: 11, covered: 2, lines: 3 });
    expect(dueDays(lines, 10, 18)).toEqual([12, 14]);
  });
});
