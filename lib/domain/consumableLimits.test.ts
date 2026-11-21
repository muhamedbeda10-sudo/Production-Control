import { describe, expect, it } from "vitest";
import { ALL_DEPARTMENTS, FABRICATION_SECTIONS, FAB_AND_WELD_SECTIONS, departmentsLabel, expandPerWorker, isLimitPeriod, issueUses, parseDepartments, periodWindow, serializeDepartments, standings, windowLabel, type LimitRule, type LimitUse } from "./consumableLimits";

const rule = (over: Partial<LimitRule>): LimitRule => ({ id: 1, itemId: 10, departments: ["WeldingTX"], basis: "pool", period: "month", qty: 15, ...over });
const use = (over: Partial<LimitUse>): LimitUse => ({ itemId: 10, department: "WeldingTX", workerId: 1, dayISO: "2026-09-28", qty: 1, ...over });

describe("fixed windows", () => {
  it("has nothing shorter than a month", () => {
    expect(isLimitPeriod("week")).toBe(false);
    expect(isLimitPeriod("day")).toBe(false);
  });

  it("takes the calendar month, and runs of months from January", () => {
    expect(periodWindow("month", "2026-02-14")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodWindow("month", "2026-12-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(periodWindow("quarter", "2026-09-28")).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(periodWindow("quarter", "2026-01-01")).toEqual({ from: "2026-01-01", to: "2026-03-31" });
  });

});

describe("departments", () => {
  it("stores them in a stable order, and '*' for all", () => {
    expect(serializeDepartments(["PaintingLV", "Maintenance", "WeldingTX", "WeldingTX"])).toBe("WeldingTX,PaintingLV,Maintenance");
    expect(serializeDepartments(ALL_DEPARTMENTS)).toBe("*");
    expect(serializeDepartments(["WeldingTX", "*"])).toBe("*");
    expect(parseDepartments("WeldingTX,PaintingLV")).toEqual(["WeldingTX", "PaintingLV"]);
    expect(parseDepartments("*")).toBe(ALL_DEPARTMENTS);
  });

  it("names the sheet's groups", () => {
    expect(departmentsLabel(ALL_DEPARTMENTS)).toBe("All departments");
    expect(departmentsLabel(FABRICATION_SECTIONS)).toBe("All fabrication");
    expect(departmentsLabel(FAB_AND_WELD_SECTIONS)).toBe("All fabrication and welding");
    expect(departmentsLabel(["WeldingTX", "WeldingLV"])).toBe("Welding TX + Welding USS/LV");
    expect(FABRICATION_SECTIONS).toContain("Channels");
    expect(FABRICATION_SECTIONS).not.toContain("WeldingTX");
  });
});

describe("a group hand-out's uses", () => {
  const issue = { itemId: 10, department: "WeldingTX", dayISO: "2026-09-28", qty: 20 };
  it("counts whole against one worker, and in equal shares across a group", () => {
    expect(issueUses({ ...issue, workerId: 7, recipientIds: [] })).toEqual([{ ...issue, workerId: 7 }]);
    const shares = issueUses({ ...issue, qty: 20, workerId: null, recipientIds: [1, 2, 3, 4, 4] });
    expect(shares.map((u) => [u.workerId, u.qty])).toEqual([[1, 5], [2, 5], [3, 5], [4, 5]]);
  });

  it("keeps a group with no workers kept on the shared limits, under no worker", () => {
    expect(issueUses({ ...issue, workerId: null, recipientIds: [] })).toEqual([{ ...issue, workerId: 0 }]);
  });

  it("gives each worker of a group his share on a per-person standing", () => {
    const rules = [rule({ basis: "person", qty: 2 })];
    const uses = issueUses({ ...issue, qty: 30, workerId: null, recipientIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    const s = standings(rules, uses, "2026-09-28")[0];
    expect(s).toMatchObject({ used: 3 });
    expect(s.over).toHaveLength(10);
  });
});

describe("checking a hand-out", () => {

  it("has no daily period any more", () => {
    expect(isLimitPeriod("day")).toBe(false);
  });
});

describe("the alarm board", () => {
  it("stands every rule in its current window", () => {
    const rules = [rule({ id: 1 }), rule({ id: 2, basis: "person", qty: 2, departments: ALL_DEPARTMENTS })];
    const uses = [use({ qty: 12 }), use({ qty: 3, workerId: 7 }), use({ qty: 1, workerId: 8 })];
    const s = standings(rules, uses, "2026-09-28");
    expect(s[0]).toMatchObject({ ruleId: 1, used: 16, limit: 15 });
    expect(s[0].ratio).toBeCloseTo(16 / 15);
    expect(s[1]).toMatchObject({ used: 12, topWorkerId: 1, over: [{ workerId: 1, used: 12 }, { workerId: 7, used: 3 }] });
  });

});

describe("per-worker and each-department limits become each department's own", () => {
  const rule = (over: Partial<LimitRule>): LimitRule => ({ id: 7, itemId: 3, departments: ["WeldingTX", "PaintingTX"], basis: "person", period: "month", qty: 2, ...over });
  const workers = new Map([["WeldingTX", 12], ["PaintingTX", 5]]);

  it("turns a per-worker number into the department's: the number × its workers", () => {
    const out = expandPerWorker([rule({})], workers);
    expect(out.map((r) => [r.departments, r.basis, r.qty, r.sourceId, r.perWorker])).toEqual([
      [["WeldingTX"], "pool", 24, 7, { qty: 2, workers: 12 }],
      [["PaintingTX"], "pool", 10, 7, { qty: 2, workers: 5 }],
    ]);
    expect(out[0].label).toBe("Welding TX (2 per worker × 12 workers)");
    expect(new Set(out.map((r) => r.id)).size).toBe(2);
    expect(out.every((r) => r.id < 0)).toBe(true);
  });

  it("counts a department with no one on the list as one worker, and says so", () => {
    const [m] = expandPerWorker([rule({ departments: ["Maintenance"] })], workers);
    expect(m.qty).toBe(2);
    expect(m.label).toMatch(/no one on the workers list/);
  });

  it("gives every department picked the whole number for 'each'", () => {
    const out = expandPerWorker([rule({ basis: "each", qty: 15 })], workers);
    expect(out.map((r) => [r.departments, r.qty, r.basis])).toEqual([[["WeldingTX"], 15, "pool"], [["PaintingTX"], 15, "pool"]]);
  });

  it("covers the staffed sections and the typed departments seen for 'every department'", () => {
    const out = expandPerWorker([rule({ departments: ALL_DEPARTMENTS })], workers, ["Store"]);
    expect(out.map((r) => r.departments[0])).toEqual(["WeldingTX", "PaintingTX", "Store"]);
  });

});

describe("periods of several months", () => {
  it("runs from January in steps of the period", () => {
    expect(periodWindow("bimonth", "2026-09-28")).toEqual({ from: "2026-09-01", to: "2026-10-31" });
    expect(periodWindow("fourmonth", "2026-09-28")).toEqual({ from: "2026-09-01", to: "2026-12-31" });
    expect(periodWindow("halfyear", "2026-09-28")).toEqual({ from: "2026-07-01", to: "2026-12-31" });
    expect(periodWindow("year", "2026-09-28")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(periodWindow("quarter", "2026-09-28")).toEqual({ from: "2026-07-01", to: "2026-09-30" });
  });
  it("names the window", () => {
    expect(windowLabel("halfyear", periodWindow("halfyear", "2026-09-28"))).toBe("Jul–Dec 2026");
    expect(windowLabel("year", periodWindow("year", "2026-09-28"))).toBe("2026");
    expect(windowLabel("quarter", periodWindow("quarter", "2026-09-28"))).toBe("Q3 2026");
  });
});

