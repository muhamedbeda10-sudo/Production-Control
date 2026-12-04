import { describe, expect, it } from "vitest";
import { buildDailyReport, monthPlanEnd, onTheDay, reportSheets, soOf, statusOf, type ReportOrder } from "./dailyReport";

const order = (o: Partial<ReportOrder>): ReportOrder => ({
  line: "TR", mo: "MO-1", soi: "S00908-1", product: "14005E13M11", fgCode: null, orderQty: 10,
  made: 0, madeToday: 0, madeDay: 0, madeNight: 0, plannedToday: null, lastPlanDay: null, fg: 0, onHold: false, ...o,
});

describe("the daily report", () => {
  it("reads the sales order off its items", () => {
    expect(soOf("S00908-1")).toBe("S00908");
    expect(soOf("S00933-1 & S00912-1 & S00933-2")).toBe("S00933 & S00912");
    expect(soOf(null)).toBeNull();
  });

  it("is Completed once all is transferred to FG, Delayed past its last plan day with units to make", () => {
    expect(statusOf({ orderQty: 10, made: 10, fg: 10, lastPlanDay: "2026-12-01", onHold: false }, "2026-12-04")).toBe("Completed");
    expect(statusOf({ orderQty: 10, made: 6, fg: 0, lastPlanDay: "2026-12-03", onHold: false }, "2026-12-04")).toBe("Delayed");
    expect(statusOf({ orderQty: 10, made: 10, fg: 4, lastPlanDay: "2026-12-03", onHold: false }, "2026-12-04")).toBe("In Progress"); // made, waiting on FG
    expect(statusOf({ orderQty: 10, made: 6, fg: 0, lastPlanDay: "2026-12-04", onHold: false }, "2026-12-04")).toBe("In Progress"); // due today, not late yet
    expect(statusOf({ orderQty: 10, made: 0, fg: 0, lastPlanDay: null, onHold: false }, "2026-12-04")).toBe("In Progress");
    expect(statusOf({ orderQty: 10, made: 6, fg: 0, lastPlanDay: "2026-12-03", onHold: true }, "2026-12-04")).toBe("In Progress"); // paused: waits on the planner
  });

  it("counts the day's output, the balance, achievement and shortage, both lines, delayed first", () => {
    const { rows, summary } = buildDailyReport(
      [
        order({ mo: "MO-2", made: 7, madeToday: 3, madeDay: 2, madeNight: 1, plannedToday: 5, fg: 3, lastPlanDay: "2026-12-06" }),
        order({ line: "LV", mo: "LV-1", soi: null, product: "SMB", orderQty: 300, made: 120, madeToday: 100, madeDay: 60, madeNight: 30, plannedToday: 150, lastPlanDay: "2026-12-02" }),
        order({ mo: "MO-3", made: 10, madeToday: 0, fg: 10 }),
      ],
      "2026-12-04",
    );
    expect(rows.map((r) => [r.mo, r.status])).toEqual([["LV-1", "Delayed"], ["MO-2", "In Progress"], ["MO-3", "Completed"]]);
    expect(rows[1]).toMatchObject({ so: "S00908", madeToday: 3, remaining: 7, achievementPct: 70, shortagePct: 30 });
    expect(rows[0]).toMatchObject({ so: null, madeToday: 100, remaining: 300, achievementPct: 40, shortagePct: 60 });
    expect(summary).toEqual({ orders: 3, completed: 1, inProgress: 1, delayed: 1, plannedToday: 155, madeToday: 103, madeDay: 62, madeNight: 31, madeNoShift: 10, madePlannedToday: 103, dayAchievementPct: 66.5 });
  });

  it("never shows a balance below nothing nor an achievement over 100%", () => {
    const [r] = buildDailyReport([order({ made: 12, madeToday: 0, fg: 11 })], "2026-12-04").rows;
    expect(r).toMatchObject({ madeToday: 0, remaining: 0, achievementPct: 100, shortagePct: 0 });
    expect(buildDailyReport([order({ orderQty: 0 })], "2026-12-04").rows[0]).toMatchObject({ achievementPct: null, shortagePct: null });
  });
});

describe("the day's achievement", () => {
  it("counts only what the orders planned that day made", () => {
    const { summary } = buildDailyReport([order({ made: 10, madeToday: 10, plannedToday: 20 }), order({ line: "LV", mo: "LV-1", made: 100, madeToday: 100, plannedToday: null })], "2026-12-04");
    expect(summary).toMatchObject({ plannedToday: 20, madeToday: 110, madePlannedToday: 10, dayAchievementPct: 50 });
  });
});

describe("the report's Excel sheets", () => {
  it("carry the page's figures: a summary, then one sheet per line", () => {
    const report = buildDailyReport([order({ made: 7, madeToday: 3, plannedToday: 5, fg: 3, lastPlanDay: "2026-12-06" }), order({ line: "LV", mo: "LV-1", orderQty: 0 })], "2026-12-04");
    const sheets = reportSheets(report, "2026-12-04");
    expect(sheets.map((s) => s.name)).toEqual(["Summary", "Transformers", "LV"]);
    expect(sheets[0].rows).toContainEqual({ Figure: "Made today", Value: 3, Note: "Complete units of both lines · day shift 0 · night shift 0 · no shift 3" });
    expect(sheets[1].rows).toEqual([expect.objectContaining({ SO: "S00908", MO: "MO-1", "Made today": 3, "No shift": 3, "Transferred to FG": 3, Remaining: 7, Status: "In Progress", "Achievement %": 70, "Shortage %": 30, "Plan due": "2026-12-06" })]);
    expect(sheets[2].rows[0]).toMatchObject({ MO: "LV-1", "Achievement %": "—", "Planned today": "—" });
  });

});

describe("which orders a day lists", () => {
  const day = new Date("2026-12-04T00:00:00Z");
  const next = new Date("2026-12-05T00:00:00Z");
  const o = { status: "open", createdAt: new Date("2026-11-01"), closedAt: null, autoClosedAt: null };
  it("an open order, one closed since the day, and any the day moved; not one made after it", () => {
    expect(onTheDay(o, day, next, false)).toBe(true);
    expect(onTheDay({ ...o, status: "closed", closedAt: new Date("2026-12-10") }, day, next, false)).toBe(true);
    expect(onTheDay({ ...o, status: "closed", closedAt: new Date("2026-12-01") }, day, next, false)).toBe(false);
    expect(onTheDay({ ...o, status: "closed", closedAt: new Date("2026-12-01") }, day, next, true)).toBe(true);
    expect(onTheDay({ ...o, createdAt: new Date("2026-12-06") }, day, next, false)).toBe(false);
  });
  it("is due by the end of its newest monthly plan", () => {
    expect(monthPlanEnd({ months: "October 2026, November 2026", source: null })).toBe("2026-11-30");
    expect(monthPlanEnd({ months: "", source: null })).toBeNull();
  });
});
