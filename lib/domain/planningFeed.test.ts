import { describe, it, expect } from "vitest";
import { balanceWeek, feedInfoFromTracker, weeklyPlanFeed } from "./planningFeed";

const plan = { planNo: 49, startISO: "2026-12-05" };
const info = new Map([["MO-1", { kva: "1000", rating: "11 KV", planQty: 40 }]]);

describe("the weekly plan as the planner reads it", () => {
  it("one row per MO, each oven day's CF/TC/TN/CB, the days sorted", () => {
    const f = weeklyPlanFeed(plan, [
      { bom: "10004E13M14", soi: "SO-9", mo: "MO-1", item: "TN", requiredQty: 40, plannerBalance: null, targetQty: 10, remark: null },
      { bom: "10004E13M14", soi: "SO-9", mo: "MO-1", item: "TC", requiredQty: 40, plannerBalance: null, targetQty: 10, remark: null },
    ], [
      { mo: "MO-1", item: "TN", ovenISO: "2026-12-07", qty: 6 },
      { mo: "MO-1", item: "TN", ovenISO: "2026-12-06", qty: 4 },
      { mo: "MO-1", item: "TC", ovenISO: "2026-12-06", qty: 10 },
      { mo: "MO-1", item: "AR", ovenISO: "2026-12-06", qty: 10 },
    ], info);
    expect(f).toMatchObject({ week: 49, start: "2026-12-05", end: "2026-12-07", ovenDays: ["2026-12-06", "2026-12-07"] });
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0]).toMatchObject({ model: "10004E13M14", so: "SO-9", mo: "MO-1", kva: "1000", kv: "11 KV", total: 40, balance: null });
    expect(f.rows[0].days["2026-12-06"]).toEqual({ CF: 0, TC: 10, TN: 4, CB: 0 });
    expect(f.rows[0].days["2026-12-07"]).toEqual({ CF: 0, TC: 0, TN: 6, CB: 0 });
  });

  it("the balance carried in: the remark's figure when given, else what the week targets beyond its days", () => {
    const f = weeklyPlanFeed(plan, [
      { bom: "B", soi: null, mo: "MO-1", item: "CF", requiredQty: 40, plannerBalance: null, targetQty: 12, remark: "BALANCE W48" },
      { bom: "B", soi: null, mo: "MO-2", item: "CB", requiredQty: 5, plannerBalance: 3, targetQty: 5, remark: "balance from week 47" },
    ], [{ mo: "MO-1", item: "CF", ovenISO: "2026-12-06", qty: 8 }, { mo: "MO-2", item: "CB", ovenISO: "2026-12-06", qty: 2 }], info);
    const [a, b] = f.rows;
    expect(a.balance).toEqual({ CF: 4, TC: 0, TN: 0, CB: 0, fromWeek: 48 });
    expect(b.balance).toEqual({ CF: 0, TC: 0, TN: 0, CB: 3, fromWeek: 47 });
    expect(b.so).toBe("");
  });

  it("an item without the planner's own figure keeps its week target beyond its days, beside one with it", () => {
    const f = weeklyPlanFeed(plan, [
      { bom: "B", soi: null, mo: "MO-1", item: "CF", requiredQty: 10, plannerBalance: 3, targetQty: 10, remark: null },
      { bom: "B", soi: null, mo: "MO-1", item: "TC", requiredQty: 10, plannerBalance: null, targetQty: 10, remark: null },
    ], [{ mo: "MO-1", item: "TC", ovenISO: "2026-12-06", qty: 6 }], info);
    expect(f.rows[0].balance).toMatchObject({ CF: 3, TC: 4 });
  });

  it("the backlog the engine adds: a balance phrase per week owed in the remark, the oldest first (ADR 0052)", () => {
    const f = weeklyPlanFeed(plan, [
      { bom: "B", soi: null, mo: "MO-1", item: "CF", requiredQty: 40, plannerBalance: null, targetQty: 8, remark: "26 CF BLNC FRM WEEK-48" },
    ], [{ mo: "MO-1", item: "CF", ovenISO: "2026-12-06", qty: 8 }], info, [
      { mo: "MO-1", bom: "B", soi: "", item: "TN", qty: 5, fromWeek: 48, due: 46350 },
      { mo: "mo-1 ", bom: "B", soi: "", item: "CF", qty: 2, fromWeek: 47, due: 46343 },
      { mo: "MO-1", bom: "B", soi: "", item: "TC", qty: 5, fromWeek: 48, due: 46350 },
      { mo: "MO-1", bom: "B", soi: "", item: "AR", qty: 9, fromWeek: 48, due: 46350 },
    ]);
    expect(f.rows).toHaveLength(1);
    // the sheet's own balance stays in the remark, the added ones follow it, as the planner reads them (parse_balances)
    expect(f.rows[0].remark).toBe("26 CF BLNC FRM WEEK-48 · 2 CF BLNC FRM WEEK-47 · 5 TC, 5 TN BLNC FRM WEEK-48");
    expect(f.rows[0].balance).toBeNull();
    expect(f.rows[0].added).toEqual([{ CF: 2, TC: 0, TN: 0, CB: 0, fromWeek: 47 }, { CF: 0, TC: 5, TN: 5, CB: 0, fromWeek: 48 }]);
  });

  it("an MO the week's sheet left out gets a row of its own; a week owed across the year end goes first", () => {
    const f = weeklyPlanFeed({ planNo: 1, startISO: "2027-01-02" }, [
      { bom: "B", soi: null, mo: "MO-1", item: "CF", requiredQty: 40, plannerBalance: null, targetQty: 8, remark: null },
    ], [{ mo: "MO-1", item: "CF", ovenISO: "2027-01-03", qty: 8 }], info, [
      { mo: "MO-9", bom: "B9", soi: "SO-9", item: "TC", qty: 3, fromWeek: 1, due: 46390 },
      { mo: "MO-9", bom: "B9", soi: "SO-9", item: "TN", qty: 1, fromWeek: 52, due: 46383 },
    ]);
    const r = f.rows.find((x) => x.mo === "MO-9")!;
    expect(r).toMatchObject({ model: "B9", so: "SO-9", days: {}, balance: null, remark: "1 TN BLNC FRM WEEK-52 · 3 TC BLNC FRM WEEK-01" });
    expect(f.rows.find((x) => x.mo === "MO-1")).not.toHaveProperty("added");
  });

  it("reads the week a balance remark names", () => {
    expect(balanceWeek("BALANCE W48")).toBe(48);
    expect(balanceWeek("balance week-47 qty")).toBe(47);
    expect(balanceWeek("no week here")).toBeNull();
    // a W at the end of a word is no week
    expect(balanceWeek("BALANCE NEW 2 PCS")).toBeNull();
  });
});

describe("each MO's line, kVA and rating from the Plan Tracker's rows", () => {
  const tracker = {
    tr: [
      { mo: "MO/100", kva: null, rating: null, required: 4 },
      { mo: "mo/100", kva: "630", rating: "11/0.4", required: 6 },
      { mo: "MO/200", kva: "1000", rating: "22/0.4", required: 2 },
    ],
    lv: [{ mo: "MO/300" }],
  };
  it("the panels' MOs are set apart; kVA and rating from the row that has them, the largest quantity; the plan's spelling kept", () => {
    const { lv, info } = feedInfoFromTracker(["MO/100", "mo/200", "MO/300", "MO/400"], tracker);
    expect([...lv]).toEqual(["MO/300"]);
    expect(info.get("MO/100")).toEqual({ kva: "630", rating: "11/0.4", planQty: 6 });
    expect(info.get("mo/200")).toEqual({ kva: "1000", rating: "22/0.4", planQty: 2 });
    expect(info.has("MO/400")).toBe(false); // not on the Plan Tracker: blank, as before
  });
  it("no engine inputs: nothing set apart, no figures", () => {
    const { lv, info } = feedInfoFromTracker(["MO/100"], null);
    expect(lv.size + info.size).toBe(0);
  });
});
