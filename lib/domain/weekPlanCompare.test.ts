import { describe, expect, it } from "vitest";
import type { WeeklyPlanFeed } from "./planningFeed";
import { compareWeekPlans, type PlanOrderUnits, type WeekCompareFacts } from "./weekPlanCompare";

const q = (CF = 0, TC = 0, TN = 0, CB = 0) => ({ CF, TC, TN, CB });
const row = (mo: string, model: string, days: Record<string, ReturnType<typeof q>>, extra: Partial<WeeklyPlanFeed["rows"][number]> = {}): WeeklyPlanFeed["rows"][number] =>
  ({ model, so: "", mo, kva: "", kv: "", total: 10, days, balance: null, remark: "", ...extra });
const feedOf = (rows: WeeklyPlanFeed["rows"]): WeeklyPlanFeed => ({ week: 50, start: "2026-12-06", end: "2026-12-10", ovenDays: ["2026-12-08", "2026-12-10"], rows });
const facts = (o: Partial<WeekCompareFacts> = {}): WeekCompareFacts => ({ libraryBoms: new Set(["b1", "b2"]), noPartsMap: new Set(), cut: () => null, ...o });
const p = (mo: string, model: string, item: string, planned: number, lastDay = "2026-12-07"): PlanOrderUnits => ({ mo, model, item, planned, lastDay });

describe("#527: the week's cutting plan against the weekly sheet", () => {
  it("matches each MO's component: the sheet's days and balance against the plan's units", () => {
    const feed = feedOf([row("MO-1", "B1", { "2026-12-08": q(2, 0, 2, 0) }, { balance: { ...q(1, 0, 0, 0), fromWeek: 49 } })]);
    const c = compareWeekPlans(feed, [p("mo-1", "B1", "CF", 3), p("MO-1", "B1", "TN", 2)], facts());
    expect(c.rows.map((r) => [r.item, r.sheet, r.planned, r.kind])).toEqual([["CF", 3, 3, "same"], ["TN", 2, 2, "same"]]);
    expect(c.counts.same).toBe(2);
  });
  it("says why an order is not planned or planned short, where the app knows", () => {
    const feed = feedOf([row("MO-1", "B9", { "2026-12-08": q(2) }), row("MO-2", "B1", { "2026-12-08": q(4) })]);
    const c = compareWeekPlans(feed, [p("MO-2", "B1", "CF", 1)], facts({ cut: (mo) => (mo === "MO-2" ? 3 : null) }));
    const [a, b] = c.rows;
    expect(a).toMatchObject({ mo: "MO-1", kind: "notPlanned" });
    expect(a.why.join()).toMatch(/no cut parts in the Planning library/);
    expect(b).toMatchObject({ mo: "MO-2", kind: "less", planned: 1, sheet: 4 });
    expect(b.why.join()).toMatch(/3 already cut/);
  });
  it("counts the backlog the app adds and lists what the plan cuts that the sheet does not ask", () => {
    const feed = feedOf([row("MO-1", "B1", { "2026-12-08": q(2) }, { added: [{ ...q(1), fromWeek: 48 }] })]);
    const c = compareWeekPlans(feed, [p("MO-1", "B1", "CF", 3), p("MO-7", "B2", "TC", 5)], facts());
    expect(c.rows[0]).toMatchObject({ sheet: 2, added: 1, planned: 3, kind: "same" });
    expect(c.rows[0].why.join()).toMatch(/1 of what is asked is backlog/);
    expect(c.rows[1]).toMatchObject({ mo: "MO-7", item: "TC", kind: "notOnSheet", planned: 5 });
  });
  it("gives an order planned by its BoM (no MO) the BoM's units in the sheet's order, the rest not on the sheet", () => {
    const feed = feedOf([row("MO-1", "B1", { "2026-12-08": q(2) }), row("MO-2", "B1", { "2026-12-10": q(2) })]);
    const c = compareWeekPlans(feed, [p("-", "B1", "CF", 5)], facts());
    expect(c.rows.map((r) => [r.mo, r.planned, r.kind, r.lastCut])).toEqual([["MO-1", 2, "same", ""], ["MO-2", 2, "same", ""], ["", 1, "notOnSheet", "2026-12-07"]]);
  });
  it("gives a short BoM pool to the order the sheet needs first", () => {
    const feed = feedOf([row("MO-A", "B1", { "2026-12-10": q(2) }), row("MO-B", "B1", { "2026-12-08": q(2) })]);
    const c = compareWeekPlans(feed, [p("", "B1", "CF", 2)], facts());
    expect(c.rows.map((r) => [r.mo, r.kind])).toEqual([["MO-A", "notPlanned"], ["MO-B", "same"]]);
  });
  it("takes an MO the sheet spells two ways as one, and gives no backlog reason to units beyond it", () => {
    const feed = feedOf([row("MO-1", "B1", { "2026-12-08": q(2) }), row("mo-1 ", "B1", { "2026-12-10": q(2) }, { added: [{ ...q(1), fromWeek: 48 }] })]);
    const c = compareWeekPlans(feed, [p("MO-1", "B1", "CF", 7)], facts());
    expect(c.rows).toHaveLength(1);
    expect(c.rows[0]).toMatchObject({ sheet: 4, added: 1, planned: 7, kind: "more", firstOven: "2026-12-08" });
    expect(c.rows[0].why).toEqual(["1 of what is asked is backlog the app adds from earlier weeks (ADR 0049)"]);
  });
  it("flags a component cut on or after its first oven day, and a BoM with no Parts Map", () => {
    const feed = feedOf([row("MO-1", "B1", { "2026-12-08": q(2) })]);
    const c = compareWeekPlans(feed, [p("MO-1", "B1", "CF", 2, "2026-12-08")], facts({ noPartsMap: new Set(["b1"]) }));
    expect(c.rows[0].why).toEqual(["cut on 2026-12-08, not before its first oven day 2026-12-08", "its BoM has no Parts Map, so its cutting papers by Parts # are not counted"]);
  });
});
