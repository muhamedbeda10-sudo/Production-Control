import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's planner tools (lib/server/ai/tools/planner.ts) against a
// stubbed planner: the week's demand is taken from Orders, a comparison is
// started (or the running one joined), waited on within the question's time,
// and comes back ranked; a preview's day is that day of the week plan; a
// built plan's day lists its models and sheets.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { comparePlanMethods, getPlannerPlan, getPlanReplan, previewPlan } from "@/lib/server/ai/tools/planner";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const ctx = (deadline = Date.now() + 600_000): ToolCtx => ({ user: {} as ToolCtx["user"], hidden: new Set(), now: new Date(), todayISO: "2026-12-04", conversationId: 1, deadline });
type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
let answer: (c: Call) => unknown;

beforeEach(() => {
  calls = [];
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const c = { url: url.replace(/^https?:\/\/[^/]+\/planning/, ""), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(c);
    const a = answer(c);
    return a instanceof Response ? a : new Response(JSON.stringify(a));
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const kpis = { late_units: 0, week_end: "2026-12-10", overflow_units: { CF: 0 }, days: 5, issued: 40 };
const perDay = [{ day: "05-Dec Sat", date: "2026-12-05", complete_sets: 30, units: { CF: 30 }, issued: 8 }, { day: "06-Dec Sun", date: "2026-12-06", complete_sets: 25, issued: 7 }];
const finished = (methods: string[]) => ({
  compare_id: "C20261204-103000", running: false, params: { start_date: "2026-12-05", lead_days: 4 },
  rows: methods.map((m, i) => ({ plan_method: m, running: false, kpis, per_day: perDay, nest: { repeat_fill: { sheets: 40 - i, programs: 3, scrap_pct: 12 }, operator: { sheets: 45, programs: 2, scrap_pct: 15 } } })),
});

describe("compare_plan_methods", () => {
  it("takes the week from Orders, starts the comparison on the next working day, waits, and ranks the result", async () => {
    let busy = 0;
    answer = (c) => {
      if (c.url === "/api/compare/status") return { compare_id: null, running: false, rows: [] };
      // free before the start, then running for two polls
      if (c.url === "/api/busy") return { sim: false, compare: busy++ > 0 && busy <= 3 };
      if (c.url === "/api/demand/main-app") return { id: "D1" };
      if (c.url === "/api/compare/start") return { compare_id: "C20261204-103000" };
      if (c.url === "/api/compare/status?id=C20261204-103000") return finished(["as_file", "by_model", "complete_sets", "least_scrap"]);
      throw new Error(c.url);
    };
    const p = comparePlanMethods.run({ day: "2026-12-06" }, ctx());
    await vi.runAllTimersAsync();
    const r = await p;
    expect(r.ok).toBe(true);
    expect(calls.find((c) => c.url === "/api/compare/start")?.body).toEqual({ demand_id: "D1", start_date: "2026-12-05", first: [], lead_days: 4, per_day_units: null });
    const o = JSON.parse(r.text);
    expect(o.best).toMatchObject({ plan_method: "least_scrap", nest_method: "repeat_fill", sheets: 37, why: "fewer sheets (37 vs 38)" });
    expect(o.combinations).toHaveLength(8);
    expect(o.methods[0].day).toMatchObject({ day: "06-Dec Sun", complete_sets: 25 });
    // the result is read once, after the light busy polls
    expect(calls.filter((c) => c.url.startsWith("/api/compare/status?id=")).length).toBe(1);
    expect(calls.filter((c) => c.url === "/api/busy").length).toBe(4);
  });

  it("joins a comparison already running instead of starting another", async () => {
    let polls = 0;
    answer = (c) => {
      if (c.url === "/api/compare/status") return { ...finished(["by_model"]), running: true };
      if (c.url === "/api/busy") return { compare: polls++ < 1 };
      if (c.url.startsWith("/api/compare/status?id=C20261204-103000")) return finished(["by_model"]);
      throw new Error(c.url);
    };
    const p = comparePlanMethods.run({}, ctx());
    await vi.runAllTimersAsync();
    expect((await p).ok).toBe(true);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("does not take a running comparison of other inputs as this one", async () => {
    answer = (c) => {
      if (c.url === "/api/compare/status") return { ...finished(["by_model"]), running: true };
      if (c.url === "/api/busy") return { sim: false, compare: true };
      throw new Error(c.url);
    };
    const r = await comparePlanMethods.run({ first: ["B9"] }, ctx());
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/comparison .* is running/);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("returns the run's id while it still runs when the question's time is nearly up", async () => {
    let started = false;
    answer = (c) => {
      if (c.url === "/api/compare/status") return { compare_id: null, running: false, rows: [] };
      if (c.url === "/api/busy") return { sim: false, compare: started };
      if (c.url === "/api/demand/main-app") return { id: "D1" };
      if (c.url === "/api/compare/start") {
        started = true;
        return { compare_id: "C20261204-103000" };
      }
      return { compare_id: "C20261204-103000", running: true, rows: [] };
    };
    const p = comparePlanMethods.run({}, ctx(Date.now() + 30_000));
    await vi.runAllTimersAsync();
    const o = JSON.parse((await p).text);
    expect(o).toMatchObject({ compare_id: "C20261204-103000", running: true });
    expect(o.note).toMatch(/get_compare_result/);
  });

  it("says plainly when the planner is not running", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const r = await comparePlanMethods.run({}, ctx());
    expect(r).toEqual({ ok: false, text: expect.stringMatching(/not reachable/) });
  });
});

describe("preview_plan", () => {
  it("sends the what-if and gives the day's models, the changes and what moved", async () => {
    const report = (late: number) => ({ kpis: { ...kpis, late_units: late }, per_day: perDay, sets_plan: [{ model: "B1", day: "06-Dec Sun", sets: 10 }, { model: "B2", day: "06-Dec Sun", sets: 15 }, { model: "B3", day: "05-Dec Sat", sets: 30 }], late: [], overflow: [] });
    answer = (c) => {
      if (c.url === "/api/busy") return { sim: false, compare: false };
      if (c.url === "/api/demand/main-app") return { id: "D1" };
      if (c.url === "/api/sim/start") return { sim_id: "S20261204-103000" };
      return { sim_id: "S20261204-103000", running: false, result: { base: report(0), scenario: report(4), moved: [{ model: "B1" }] }, params: { plan_method: "by_model" } };
    };
    const p = previewPlan.run({ day: "06-Dec Sun", plan_method: "complete_sets", scenario: { capacity: [{ date: "2026-12-06", units: { CF: 0 } }], urgent: [{ model: "B9", CF: 2 }] } }, ctx());
    await vi.runAllTimersAsync();
    const r = await p;
    const start = calls.find((c) => c.url === "/api/sim/start")!.body as Record<string, unknown>;
    expect(start).toMatchObject({ plan_method: "complete_sets", nest_method: null, scenario: { urgent: [{ model: "B9", CF: 2, so: "URGENT" }], capacity: [{ date: "2026-12-06", units: { CF: 0 } }], shortage: [] } });
    const o = JSON.parse(r.text);
    expect(o.base.models.map((m: { model: string }) => m.model)).toEqual(["B2", "B1"]);
    expect(o.changes).toEqual([{ kpi: "late_units", base: 0, scenario: 4 }]);
    expect(o.moved).toHaveLength(1);
  });
  it("ADR 0067: sends the sheets a day with Fit the nesting only, the planner's own unless the person names one", async () => {
    const report = { kpis, per_day: perDay, sets_plan: [], late: [], overflow: [] };
    answer = (c) => {
      if (c.url === "/api/busy") return { sim: false, compare: false };
      if (c.url === "/api/demand/main-app") return { id: "D1" };
      if (c.url === "/api/sim/start") return { sim_id: "S20261204-103000" };
      return { sim_id: "S20261204-103000", running: false, result: { base: report }, params: { plan_method: "fit_nesting" } };
    };
    const start = async (input: Parameters<typeof previewPlan.run>[0]) => {
      calls.length = 0;
      const p = previewPlan.run(input, ctx());
      await vi.runAllTimersAsync();
      return { r: await p, body: calls.find((c) => c.url === "/api/sim/start")?.body as Record<string, unknown> | undefined };
    };
    expect((await start({ plan_method: "fit_nesting", fit: { sheets_per_day: 80 } })).body).toMatchObject({ plan_method: "fit_nesting", fit: { sheets_per_day: 80, change_min: 15 } });
    expect((await start({ plan_method: "fit_nesting" })).body).toMatchObject({ fit: { sheets_per_day: 90, change_min: 15 } });
    expect((await start({ plan_method: "by_model" })).body).not.toHaveProperty("fit");
    const wrong = await start({ fit: { sheets_per_day: 80 } });                  // no method = by_model: refused before any run
    expect(wrong.r).toMatchObject({ ok: false }); expect(wrong.r.text).toMatch(/fit_nesting only/); expect(wrong.body).toBeUndefined();
  });
  it("ADR 0069: an order the person names goes as the planner's own order line, and the preview says what it cost", async () => {
    const picks = { orders_first: [{ model: "44004E13M12", so: "SO-1", mo: "45409", units: 13, first_day: "05-Dec Sat", last_day: "05-Dec Sat" }], oven_days: [], late_units: 12, late_units_without: 8, later: [] };
    answer = (c) => {
      if (c.url === "/api/busy") return { sim: false, compare: false };
      if (c.url === "/api/demand/main-app") return { id: "D1" };
      if (c.url === "/api/demand/preview?id=D1") return { ok: true, lines: [{ model: "44004E13M12", so: "SO-1", mo: "45409" }] };
      if (c.url === "/api/backlog") return { rows: [{ model: "14002E13M13", so: "SO-3", mo: "44773", assy: "TN", open_units: 4 }] };
      if (c.url === "/api/sim/start") return { sim_id: "S20261204-103000" };
      return { sim_id: "S20261204-103000", running: false, result: { base: { kpis, per_day: perDay, sets_plan: [], late: [], overflow: [], fit: { picks } } }, params: { plan_method: "fit_nesting" } };
    };
    const start = async (fit: Record<string, unknown>) => {
      calls.length = 0;
      const p = previewPlan.run({ plan_method: "fit_nesting", fit }, ctx());
      await vi.runAllTimersAsync();
      return { r: await p, body: calls.find((c) => c.url === "/api/sim/start")?.body as Record<string, unknown> | undefined };
    };
    const ok = await start({ orders_first: [{ mo: "45409" }], oven_days: [{ mo: "44773", day: "2026-12-16" }] });      // the second is a backlog line
    expect(ok.body).toMatchObject({ fit: { sheets_per_day: 90, change_min: 15, orders_first: [{ model: "44004E13M12", so: "SO-1", mo: "45409" }], oven_days: [{ model: "14002E13M13", so: "SO-3", mo: "44773", day: "2026-12-16" }] } });
    expect(JSON.parse(ok.r.text).base.own_inputs).toEqual(picks);
    const wrong = await start({ orders_first: [{ mo: "99999" }] });                // not a line of the demand: refused before any run
    expect(wrong.r).toMatchObject({ ok: false }); expect(wrong.r.text).toMatch(/MO 99999 is not an order line/); expect(wrong.body).toBeUndefined();
    calls.length = 0;                                                              // no order named: the planner's lines are not read
    const p = previewPlan.run({ plan_method: "fit_nesting" }, ctx()); await vi.runAllTimersAsync(); await p;
    expect(calls.some((c) => c.url.startsWith("/api/demand/preview") || c.url === "/api/backlog")).toBe(false);
  });
  it("ADR 0056: sends a laser down and the nest tick, and gives each laser's day in hours and the closed thicknesses", async () => {
    const report = { kpis, per_day: perDay, sets_plan: [], late: [], overflow: [] };
    const side = (down: boolean) => ({
      lasers: [{ day: "06-Dec Sun", laser: "BOD1", name: "Bodor 6K", sheets: 20, pieces: 400, minutes: down ? 0 : 615, down }, { day: "05-Dec Sat", laser: "BOD1", name: "Bodor 6K", sheets: 9, pieces: 100, minutes: 300, down: false }],
      not_cut: [],
    });
    answer = (c) => {
      if (c.url === "/api/busy") return { sim: false, compare: false };
      if (c.url === "/api/demand/main-app") return { id: "D1" };
      if (c.url === "/api/sim/start") return { sim_id: "S20261204-103000" };
      return { sim_id: "S20261204-103000", running: false, result: { base: report, scenario: { ...report, laser_down: { windows: [], closed: { "2026-12-06": [8, 10] } } }, moved: [], lasers: { base: side(false), scenario: side(true) } } };
    };
    const down = [{ machine: "BOD1", from: "2026-12-06", to: "2026-12-06" }];
    const p = previewPlan.run({ day: "2026-12-06", nest: true, scenario: { laser_down: down } }, ctx());
    await vi.runAllTimersAsync();
    const o = JSON.parse((await p).text);
    expect(calls.find((c) => c.url === "/api/sim/start")!.body).toMatchObject({ nest: true, scenario: { laser_down: down, urgent: [], capacity: [], shortage: [] } });
    expect(o.laser_down.closed).toEqual({ "2026-12-06": [8, 10] });
    expect(o.lasers.base.per_day).toEqual([{ day: "06-Dec Sun", laser: "BOD1", sheets: 20, pieces: 400, hours: 10.3 }]);
    expect(o.lasers.what_if.per_day).toEqual([{ day: "06-Dec Sun", laser: "BOD1", sheets: 20, pieces: 400, hours: 0, down: true }]);
  });
  it("does not start a preview while another run is going", async () => {
    answer = () => ({ sim: false, compare: true });
    const r = await previewPlan.run({}, ctx());
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/get_compare_result/);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});

describe("get_planner_plan", () => {
  it("gives one day of a built plan: its models, sets and sheets", async () => {
    answer = () => ({
      path: "90_Plans/x/Cutting_Plan.xlsx", name: "Cutting_Plan.xlsx", days: ["05-Dec Sat", "06-Dec Sun"], models: ["B1", "B2"],
      finished: [{ day: "06-Dec Sun", model: "B1", sets: 5, CF: 5, TC: 5 }, { day: "05-Dec Sat", model: "B2", sets: 9 }],
      issue: { "06-Dec Sun": [{ machine: "BOD1", material: "MS HR", thk: 3, size: "1500x3000", issue: 4, net: 3.2 }, { machine: "Total", issue: 4, net: 3.2 }] },
      check: { verdict: "RELEASE OK", passed: 12, total: 12, items: [] },
    });
    const r = await getPlannerPlan.run({ path: "90_Plans/x/Cutting_Plan.xlsx", day: "2026-12-06" }, ctx());
    const o = JSON.parse(r.text);
    expect(o).toMatchObject({ day: "06-Dec Sun", complete_sets: 5, models: [{ model: "B1", sets: 5, CF: 5, TC: 5, TN: 0, CB: 0 }], sheets_total: { issue: 4 } });
    expect(o.sheets).toHaveLength(1);
  });
});

describe("get_plan_replan (ADR 0072)", () => {
  it("lists the first changed lines in the planner's order and counts the rest", async () => {
    const line = (i: number, change: string, ends: string) => ({ model: `B${i}`, so: "S", mo: `M${i}`, assy: "CF", units_before: 2, units_after: change === "more" ? 3 : 2, change, ends, before: [], after: [] });
    const lines = [line(0, "more", "later"), line(1, "later", "later"), line(2, "more", "same"), ...Array.from({ length: 41 }, (_, i) => line(i + 3, "sooner", "sooner"))];
    answer = () => ({
      ok: false, reason: "Only an accepted plan is planned again: accept it first", offer: false, plan: "R2",
      of: { plan: "R1", path: "90_Plans/a/Cutting_Plan.xlsx", frozen_day: "2026-12-12", first_day: "2026-12-13", moved: { days: [], lines, totals: { lines: 44, sooner: 41, later: 2, more_units: 2, fewer_units: 0 } } },
    });
    const o = JSON.parse((await getPlanReplan.run({ path: "90_Plans/b/Cutting_Plan.xlsx" }, ctx())).text);
    expect(o.of.moved.lines.rows.map((l: { model: string }) => l.model)).toEqual(lines.slice(0, 40).map((l) => l.model));
    expect(o.of.moved.lines.more).toBe(4);
    expect(o.of.moved.totals.later).toBe(2);
  });
});
