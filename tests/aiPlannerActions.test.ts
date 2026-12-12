import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The planner's proposals (lib/server/ai/tools/plannerActions.ts) against a
// stubbed planner: a build card is made on the week's plan from Orders and,
// approved, starts ONE nested build with the methods picked; it is out of date
// once the week's plan changes. An accept card is offered only for an app plan
// whose release check passes in full, and is out of date once the plan is built
// again. A re-plan card (ADR 0072) is made only on a plan the planner says can
// be planned again, and the accept card of a re-plan says what it takes over.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { AI_ACTIONS } from "@/lib/server/ai/tools";
import type { ActionDef, Proposal, ToolCtx } from "@/lib/server/ai/tools/types";
import type { User } from "@prisma/client";

const ctx: ToolCtx = { user: { id: 1, name: "Beda" } as User, hidden: new Set(), now: new Date("2026-12-04T08:00:00Z"), todayISO: "2026-12-04", conversationId: 1 };
const build = AI_ACTIONS.get("propose_build_plan") as ActionDef<Record<string, unknown>>;
const accept = AI_ACTIONS.get("propose_accept_plan") as ActionDef<{ path: string }>;
const replan = AI_ACTIONS.get("propose_replan_plan") as ActionDef<{ path: string }>;
type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
let answer: (c: Call) => unknown;

beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const c = { url: url.replace(/^https?:\/\/[^/]+\/planning/, ""), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(c);
    const a = answer(c);
    return a instanceof Response ? a : new Response(JSON.stringify(a));
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("propose_build_plan", () => {
  let demand = "D1";
  let building = false;
  beforeEach(() => {
    demand = "D1";
    building = false;
    answer = (c) => {
      if (c.url === "/api/busy") return { run: building, sim: false, compare: false };
      if (c.url === "/api/demand/main-app") return { id: demand };
      if (c.url === "/api/run/start") return { run_id: "R20261204-101500", folder: "x" };
      throw new Error(c.url);
    };
  });

  it("makes a card on the week's plan with the planner's defaults made explicit", async () => {
    const p = (await build.prepare({ plan_method: "complete_sets", nest_method: "operator" }, ctx)) as Proposal;
    expect(p.title).toBe("Build the week plan — Complete sets first + Operator");
    expect(p.snapshot).toEqual({ demand_id: "D1", start_date: "2026-12-05", first: [], lead_days: 4, per_day_units: null });
    expect(p.changes.find((c) => c.label === "First cutting day")?.after).toBe("2026-12-05");
    expect(calls.some((c) => c.url === "/api/run/start")).toBe(false);
  });
  it("is not offered while a plan is being built", async () => {
    building = true;
    expect(await build.prepare({ plan_method: "by_model", nest_method: "repeat_fill" }, ctx)).toMatch(/being built/);
  });
  it("is out of date once the week's plan in Orders changed", async () => {
    const p = (await build.prepare({ plan_method: "by_model", nest_method: "repeat_fill" }, ctx)) as Proposal;
    expect(await build.recheck!({}, p.snapshot)).toBeNull();
    demand = "D2";
    expect(await build.recheck!({}, p.snapshot)).toMatch(/changed/);
  });
  it("approved, starts one build WITH nesting on the card's inputs — never an accept", async () => {
    const input = { plan_method: "least_scrap", nest_method: "hybrid", first: ["14002E13M13"], per_day_units: { default: 25 } };
    const p = (await build.prepare(input, ctx)) as Proposal;
    const said = await build.execute(input, ctx.user, p.snapshot);
    expect(calls.find((c) => c.url === "/api/run/start")?.body).toEqual({
      demand_id: "D1", mode: "auto", per_day: 0, nesting: true, weights: "balanced", scenario: null, nest_settings: null,
      start_date: "2026-12-05", first: ["14002E13M13"], lead_days: 4, per_day_units: { default: 25 }, plan_method: "least_scrap", nest_method: "hybrid",
    });
    expect(said).toContain("R20261204-101500");
    expect(calls.some((c) => c.url.includes("accept"))).toBe(false);
  });
  it("ADR 0067: Fit the nesting builds with the sheets a day the card shows, the person's figure or the planner's own", async () => {
    const own = (await build.prepare({ plan_method: "fit_nesting", nest_method: "repeat_fill" }, ctx)) as Proposal;
    expect(own.changes.find((c) => c.label === "Sheets a day")?.after).toMatch(/^90 net sheets/);
    expect(own.snapshot.fit).toEqual({ sheets_per_day: 90, change_min: 15 });
    const input = { plan_method: "fit_nesting", nest_method: "repeat_fill", fit: { sheets_per_day: 80 } };
    const p = (await build.prepare(input, ctx)) as Proposal;
    expect(p.changes.find((c) => c.label === "Sheets a day")?.after).toMatch(/^80 net sheets/);
    await build.execute(input, ctx.user, p.snapshot);
    expect(calls.find((c) => c.url === "/api/run/start")?.body).toMatchObject({ plan_method: "fit_nesting", fit: { sheets_per_day: 80, change_min: 15 } });
    // every other method: no sheets a day on the card or in the build, and the settings are refused in words
    const other = (await build.prepare({ plan_method: "by_model", nest_method: "repeat_fill" }, ctx)) as Proposal;
    expect(other.changes.some((c) => c.label === "Sheets a day")).toBe(false);
    expect(other.snapshot).not.toHaveProperty("fit");
    expect(await build.prepare({ plan_method: "by_model", nest_method: "repeat_fill", fit: { sheets_per_day: 80 } }, ctx)).toMatch(/fit_nesting only/);
  });
  it("ADR 0069: the card names the orders first and the oven days typed for this plan, and builds with them", async () => {
    const base = answer;
    answer = (c) => (c.url === "/api/demand/preview?id=D1" ? { lines: [{ model: "44004E13M12", so: "SO-1", mo: "45409" }, { model: "14002E13M13", so: "SO-3", mo: "44773" }] }
      : c.url === "/api/backlog" ? { rows: [] } : base(c));
    const input = { plan_method: "fit_nesting", nest_method: "repeat_fill", fit: { orders_first: [{ mo: "44773" }], oven_days: [{ mo: "45409", day: "2026-12-16" }] } };
    const p = (await build.prepare(input, ctx)) as Proposal;
    expect(p.changes.find((c) => c.label === "Orders first")?.after).toMatch(/^14002E13M13 \/ SO-3 \/ 44773 \(before everything else, the backlog too/);
    expect(p.changes.find((c) => c.label === "Oven days for this plan")?.after).toMatch(/^44004E13M12 \/ SO-1 \/ 45409 = 2026-12-16 \(this plan only/);
    await build.execute(input, ctx.user, p.snapshot);
    expect(calls.find((c) => c.url === "/api/run/start")?.body).toMatchObject({ fit: {
      sheets_per_day: 90, change_min: 15, orders_first: [{ model: "14002E13M13", so: "SO-3", mo: "44773" }], oven_days: [{ model: "44004E13M12", so: "SO-1", mo: "45409", day: "2026-12-16" }],
    } });
    // an order that is not a line of the demand: no card, said in words
    expect(await build.prepare({ ...input, fit: { orders_first: [{ mo: "99999" }] } }, ctx)).toMatch(/MO 99999 is not an order line/);
    // a plan with none: no such lines on the card
    const none = (await build.prepare({ plan_method: "fit_nesting", nest_method: "repeat_fill" }, ctx)) as Proposal;
    expect(none.changes.some((c) => c.label === "Orders first" || c.label === "Oven days for this plan")).toBe(false);
  });
  it("approved while another build runs, refuses with the reason", async () => {
    const p = (await build.prepare({ plan_method: "by_model", nest_method: "auto" }, ctx)) as Proposal;
    building = true;
    await expect(build.execute({ plan_method: "by_model", nest_method: "auto" }, ctx.user, p.snapshot)).rejects.toThrow(/being built/);
  });
});

describe("propose_accept_plan", () => {
  const path = "90_Plans/TX_APP_2026-12-04_101500_w49/Cutting_Plan_TX_W49.xlsx";
  let plan: Record<string, unknown>;
  let accepted = false;
  let refusal: string | null = null;
  beforeEach(() => {
    accepted = false;
    refusal = null;
    plan = { name: "Cutting_Plan_TX_W49.xlsx", path, mtime: 1_700_000_000, app_run: true, check: { passed: 12, total: 12, verdict: "RELEASE OK" } };
    answer = (c) => {
      if (c.url === "/api/plans") return [plan];
      // no /api/run/status: whether the plan is nested does not matter (ADR 0046), an unknown call throws
      if (c.url.startsWith("/api/plan/actuals")) return { accepted, rows: accepted ? [{}] : [] };
      if (c.url.startsWith("/api/plan/accept_check")) return { ok: !refusal, reason: refusal };
      if (c.url === "/api/plan/accept") return { recorded: 48, carried: 3, workbook: 0, conflicts: 1, pieces: 900 };
      throw new Error(c.url);
    };
  });

  it("makes a card for an app plan whose release check passes in full", async () => {
    const p = (await accept.prepare({ path }, ctx)) as Proposal;
    expect(p).toMatchObject({ title: "Accept Cutting_Plan_TX_W49.xlsx", risk: "high", snapshot: { path, mtime: 1_700_000_000 } });
    expect(p.changes.some((c) => c.label === "Would nest badly")).toBe(false);      // a planner that does not say: no line
  });
  it("ADR 0067: names the days of a Fit-the-nesting plan that would nest badly, as the planning screen does before Accept", async () => {
    const base = answer;
    const warnings = ["12-Dec Sat: 72 expected sheets, more than a tenth over the 60 a day", "17-Dec Thu: the expected sheets are used 40.4% (under 60%)"];
    answer = (c) => (c.url.startsWith("/api/plan/fit") ? { available: true, warnings } : base(c));
    const p = (await accept.prepare({ path }, ctx)) as Proposal;
    expect(p.changes.filter((c) => c.label === "Would nest badly").map((c) => c.after)).toEqual(warnings);
    answer = (c) => (c.url.startsWith("/api/plan/fit") ? { available: false } : base(c));       // a plan of another method
    expect(((await accept.prepare({ path }, ctx)) as Proposal).changes.some((c) => c.label === "Would nest badly")).toBe(false);
  });
  it("is not offered for a plan whose check does not pass in full, one not built by the app, or one already accepted (with or without nesting, ADR 0046)", async () => {
    plan.check = { passed: 11, total: 12, verdict: "RELEASE BLOCKED (item 6)" };
    expect(await accept.prepare({ path }, ctx)).toMatch(/does not pass in full \(11\/12/);
    plan.check = { passed: 12, total: 12, verdict: "RELEASE OK" };
    plan.app_run = false;
    expect(await accept.prepare({ path }, ctx)).toMatch(/built by the planner app/);
    plan.app_run = true;
    accepted = true;
    expect(await accept.prepare({ path }, ctx)).toBe("This plan is already accepted.");
    expect(await accept.prepare({ path: "90_Plans/none.xlsx" }, ctx)).toMatch(/no built plan/);
  });
  it("ADR 0030: is not offered, and goes out of date, when the planner would refuse it (PLN-1: same week accepted, backlog changed)", async () => {
    const p = (await accept.prepare({ path }, ctx)) as Proposal;
    refusal = "Plan R0 of the same week plan (W49.xlsx / WEEK-49) is already accepted: accepting this one too would plan the same parts twice";
    expect(await accept.prepare({ path }, ctx)).toBe(`It cannot be accepted now: ${refusal}`);
    expect(await accept.recheck!({ path }, p.snapshot)).toBe(refusal);
  });
  it("ADR 0072: the card of a re-plan says what it takes over and what it moved, and the outcome when it comes onto the machines", async () => {
    const base = answer;
    const of = { plan: "R1", path: "90_Plans/a.xlsx", frozen_day: "2026-12-12", first_day: "2026-12-13", moved: { days: [], lines: [], totals: { lines: 59, sooner: 18, later: 17, more_units: 6, fewer_units: 3 } } };
    answer = (c) => (c.url.startsWith("/api/plan/replan") ? { ok: false, reason: "Only an accepted plan is planned again: accept it first", offer: false, of } : base(c));
    const p = (await accept.prepare({ path }, ctx)) as Proposal;
    expect(p.changes.find((c) => c.label === "Re-plan")?.after).toBe("Plan R1 keeps 2026-12-12 and the days before it; this plan takes the rest of its units and is the one being cut from 2026-12-13");
    expect(p.changes.find((c) => c.label === "What it moved")?.after).toBe("59 order lines against that plan's later days: 18 end sooner, 17 end later; 6 units not cut planned again, 3 cut ahead left out");
    expect(await accept.execute({ path }, ctx.user, p.snapshot)).toMatch(/It is a re-plan: bring it onto the machines \(Machine plan → From Planning\) on 2026-12-13, its first day, not before\.$/);
    // any other plan (the planner says it is no re-plan, or does not say): neither line, the outcome as before
    answer = (c) => (c.url.startsWith("/api/plan/replan") ? { ok: false, reason: "x", offer: false, of: null } : base(c));
    const plain = (await accept.prepare({ path }, ctx)) as Proposal;
    expect(plain.changes.some((c) => c.label === "Re-plan" || c.label === "What it moved")).toBe(false);
    expect(plain.snapshot).not.toHaveProperty("replan_first_day");
  });
  it("is out of date once the plan was built again, and approved accepts it", async () => {
    const p = (await accept.prepare({ path }, ctx)) as Proposal;
    expect(await accept.recheck!({ path }, p.snapshot)).toBeNull();
    expect(await accept.execute({ path }, ctx.user, p.snapshot)).toBe("Accepted by Beda: 48 rows of units recorded as the open demand, 3 backlog rows carried; 1 backlog conflicts wait for a choice in Planning → Plans.");
    expect(calls.find((c) => c.url === "/api/plan/accept")?.body).toEqual({ path });
    plan.mtime = 1_700_000_500;
    expect(await accept.recheck!({ path }, p.snapshot)).toMatch(/built again/);
  });
});

describe("propose_replan_plan (ADR 0072)", () => {
  const path = "90_Plans/TX_APP_2026-12-10_101500_WEEK-50/Cutting_Plan_TX_WEEK-50_fit_nesting.xlsx";
  let plan: Record<string, unknown>;
  let state: Record<string, unknown>;
  let building = false;
  beforeEach(() => {
    building = false;
    plan = { name: "Cutting_Plan_TX_WEEK-50_fit_nesting.xlsx", path, mtime: 1_700_000_000, app_run: true, check: { passed: 13, total: 13, verdict: "RELEASE OK" } };
    state = { ok: true, reason: null, offer: true, plan: "R1", frozen_day: "2026-12-12", first_day: "2026-12-13", units: { CF: 235, TC: 306, TN: 306, CB: 0 }, of: null };
    answer = (c) => {
      if (c.url === "/api/busy") return { run: building, sim: false, compare: false };
      if (c.url === "/api/plans") return [plan];
      if (c.url.startsWith("/api/plan/replan?")) return state;
      if (c.url === "/api/plan/replan" && c.method === "POST") return { run_id: "R20261212-220436", folder: "x" };
      throw new Error(c.url);
    };
  });

  it("makes a card with the day the plan keeps, the new plan's first day and the units by the cuts last read", async () => {
    const p = (await replan.prepare({ path }, ctx)) as Proposal;
    expect(p).toMatchObject({ title: "Re-plan Cutting_Plan_TX_WEEK-50_fit_nesting.xlsx", risk: "low", snapshot: { path, mtime: 1_700_000_000, frozen_day: "2026-12-12" } });
    expect(p.changes.find((c) => c.label === "It keeps")?.after).toBe("2026-12-12 and every day before it");
    expect(p.changes.find((c) => c.label === "The new plan starts")?.after).toBe("2026-12-13");
    expect(p.changes.find((c) => c.label === "Units to plan again")?.after).toBe("CF 235, TC 306, TN 306 by the cuts last read (they are read again at the build)");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
  it("is not offered for a plan the planner refuses to plan again, a plan that is gone, or while a plan is being built", async () => {
    state = { ok: false, reason: "Only a plan of the method Fit the nesting is planned again", offer: false, of: null };
    expect(await replan.prepare({ path }, ctx)).toBe("This plan cannot be planned again now: Only a plan of the method Fit the nesting is planned again");
    expect(await replan.prepare({ path: "90_Plans/none.xlsx" }, ctx)).toMatch(/no built plan/);
    building = true;
    expect(await replan.prepare({ path }, ctx)).toMatch(/being built/);
  });
  it("is out of date once the plan cannot be planned again or keeps another day; approved, starts ONE re-plan of that plan", async () => {
    const p = (await replan.prepare({ path }, ctx)) as Proposal;
    expect(await replan.recheck!({ path }, p.snapshot)).toBeNull();
    state = { ...state, frozen_day: "2026-12-13", first_day: "2026-12-14" };          // the next day: the card's days are old
    expect(await replan.recheck!({ path }, p.snapshot)).toMatch(/day the plan keeps changed/);
    state = { ok: false, reason: "Plan R2 already planned this plan again: re-plan that one", offer: true, of: null };
    expect(await replan.recheck!({ path }, p.snapshot)).toMatch(/already planned this plan again/);
    state = { ok: true, reason: null, offer: true, plan: "R1", frozen_day: "2026-12-12", first_day: "2026-12-13", units: null, of: null };
    expect(await replan.execute({ path }, ctx.user, p.snapshot)).toMatch(/^Re-plan R20261212-220436 started for Beda\./);
    expect(calls.filter((c) => c.method === "POST").map((c) => [c.url, c.body])).toEqual([["/api/plan/replan", { path }]]);
    building = true;
    await expect(replan.execute({ path }, ctx.user, p.snapshot)).rejects.toThrow(/being built/);
  });
});
