import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The planner's proposals (lib/server/ai/tools/plannerActions.ts) against a
// stubbed planner: a build card is made on the week's plan from Orders and,
// approved, starts ONE nested build with the methods picked; it is out of date
// once the week's plan changes. An accept card is offered only for an app plan
// whose release check passes in full, and is out of date once the plan is built
// again.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { AI_ACTIONS } from "@/lib/server/ai/tools";
import type { ActionDef, Proposal, ToolCtx } from "@/lib/server/ai/tools/types";
import type { User } from "@prisma/client";

const ctx: ToolCtx = { user: { id: 1, name: "Beda" } as User, hidden: new Set(), now: new Date("2026-12-04T08:00:00Z"), todayISO: "2026-12-04", conversationId: 1 };
const build = AI_ACTIONS.get("propose_build_plan") as ActionDef<Record<string, unknown>>;
const accept = AI_ACTIONS.get("propose_accept_plan") as ActionDef<{ path: string }>;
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
    expect(await build.recheck({}, p.snapshot)).toBeNull();
    demand = "D2";
    expect(await build.recheck({}, p.snapshot)).toMatch(/changed/);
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
  let nesting = "yes";
  let refusal: string | null = null;
  beforeEach(() => {
    accepted = false;
    nesting = "yes";
    refusal = null;
    plan = { name: "Cutting_Plan_TX_W49.xlsx", path, mtime: 1_700_000_000, app_run: true, check: { passed: 12, total: 12, verdict: "RELEASE OK" } };
    answer = (c) => {
      if (c.url === "/api/plans") return [plan];
      if (c.url === "/api/run/status") return { running: false, runs: [{ run_id: "R1", excel: path, nesting }] };
      if (c.url.startsWith("/api/plan/actuals")) return { accepted, rows: accepted ? [{}] : [] };
      if (c.url.startsWith("/api/plan/accept_check")) return { ok: !refusal, reason: refusal };
      if (c.url === "/api/plan/accept") return { recorded: 48, carried: 3, workbook: 0, conflicts: 1, pieces: 900 };
      throw new Error(c.url);
    };
  });

  it("makes a card for an app plan whose release check passes in full", async () => {
    const p = (await accept.prepare({ path }, ctx)) as Proposal;
    expect(p).toMatchObject({ title: "Accept Cutting_Plan_TX_W49.xlsx", risk: "high", snapshot: { path, mtime: 1_700_000_000 } });
  });
  it("is not offered for a plan whose check does not pass in full, one not built by the app, or one already accepted (with or without nesting, ADR 0045)", async () => {
    plan.check = { passed: 11, total: 12, verdict: "RELEASE BLOCKED (item 6)" };
    expect(await accept.prepare({ path }, ctx)).toMatch(/does not pass in full \(11\/12/);
    plan.check = { passed: 12, total: 12, verdict: "RELEASE OK" };
    plan.app_run = false;
    expect(await accept.prepare({ path }, ctx)).toMatch(/built by the planner app/);
    plan.app_run = true;
    nesting = "no";                                           // ADR 0045: a plan without nesting is accepted too
    expect(await accept.prepare({ path }, ctx)).toMatchObject({ title: "Accept Cutting_Plan_TX_W49.xlsx" });
    nesting = "yes";
    accepted = true;
    expect(await accept.prepare({ path }, ctx)).toBe("This plan is already accepted.");
    expect(await accept.prepare({ path: "90_Plans/none.xlsx" }, ctx)).toMatch(/no built plan/);
  });
  it("ADR 0030: is not offered, and goes out of date, when the planner would refuse it (PLN-1: same week accepted, backlog changed)", async () => {
    const p = (await accept.prepare({ path }, ctx)) as Proposal;
    refusal = "Plan R0 of the same week plan (W49.xlsx / WEEK-49) is already accepted: accepting this one too would plan the same parts twice";
    expect(await accept.prepare({ path }, ctx)).toBe(`It cannot be accepted now: ${refusal}`);
    expect(await accept.recheck({ path }, p.snapshot)).toBe(refusal);
  });
  it("is out of date once the plan was built again, and approved accepts it", async () => {
    const p = (await accept.prepare({ path }, ctx)) as Proposal;
    expect(await accept.recheck({ path }, p.snapshot)).toBeNull();
    expect(await accept.execute({ path }, ctx.user, p.snapshot)).toBe("Accepted by Beda: 48 rows of units recorded as the open demand, 3 backlog rows carried; 1 backlog conflicts wait for a choice in Planning → Plans.");
    expect(calls.find((c) => c.url === "/api/plan/accept")?.body).toEqual({ path });
    plan.mtime = 1_700_000_500;
    expect(await accept.recheck({ path }, p.snapshot)).toMatch(/built again/);
  });
});
