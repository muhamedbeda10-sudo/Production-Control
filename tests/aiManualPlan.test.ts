import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Planning WITH the person (#504, ADR 0058) against a stubbed planner: the
// assistant opens the Manual plan session of the week's inputs (found again, or
// made and waited for), edits its Day layout, sends every layout to the engine's
// check and saves it; a build card is made only on a layout without errors and
// carries it as manual_days; batch sizes and nesting by day are cards on a
// built plan.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { AI_ACTIONS, AI_TOOLS } from "@/lib/server/ai/tools";
import { checkToolInput } from "@/lib/server/ai/input";
import type { ActionDef, AnyReadTool, Proposal, ToolCtx } from "@/lib/server/ai/tools/types";
import type { User } from "@prisma/client";

const ctx: ToolCtx = { user: { id: 1, name: "Beda" } as User, hidden: new Set(), now: new Date("2026-12-12T08:00:00Z"), todayISO: "2026-12-12", conversationId: 1 };
const tool = (n: string) => AI_TOOLS.find((t) => t.name === n) as AnyReadTool;
const action = (n: string) => AI_ACTIONS.get(n) as ActionDef<Record<string, unknown>>;
type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
let answer: (c: Call) => unknown;

beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const c = { url: url.replace(/^https?:\/\/[^/]+\/planning/, ""), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(c);
    return new Response(JSON.stringify(answer(c)));
  }));
});
afterEach(() => vi.unstubAllGlobals());

const row = (model: string, so: string, mo: string, u: Record<string, number>) => ({ model, so, mo, CF: 0, TC: 0, TN: 0, CB: 0, ...u });
const SID = "M20261212-080000";
const summary = { complete_sets_week: 20, complete_sets_total: 20, late_units: 0, late_unit_days: 0, issued: 90, waste: 3.5, overflow_units: 0, days: 2 };
const session = (draft: unknown = null) => ({
  session_id: SID, best: "by_model",
  days: [{ date: "2026-12-13", label: "13-Dec Sun", limit: { CF: 30 }, in_week: true }, { date: "2026-12-14", label: "14-Dec Mon", limit: { CF: 30 }, in_week: true }],
  lines: [{ model: "A100", so: "S1", mo: "M1", backlog: true, units: { TN: 10, TC: 10 } }, { model: "B200", so: "S2", mo: "M2", backlog: false, units: { CF: 5 } }],
  methods: {
    by_model: { layout: { "2026-12-13": [row("A100", "S1", "M1", { TN: 10, TC: 10 })], "2026-12-14": [row("B200", "S2", "M2", { CF: 5 })] }, summary },
    complete_sets: { layout: {}, summary: { ...summary, complete_sets_week: 18 } },
  },
  draft, params: { start_date: "2026-12-13", week_end: "2026-12-17" },
  inputs: { demand_id: "D1", start_date: "2026-12-13", priority_first: [], lead_days: 4, per_day_units: null, tracker_id: null, weekly_sheet: null, scenario: null },
});
const check = (errors = 0) => ({
  ok: errors === 0, errors, warnings: 1,
  issues: [{ level: "warning", rule: "late", text: "late one" }, ...Array.from({ length: errors }, (_, i) => ({ level: "error", rule: "missing", text: `missing ${i}` }))],
  summary, per_day: [{ day: "13-Dec Sun", date: "2026-12-13", complete_sets: 10, issued: 50, late_units: 0 }],
  compare: { best: "by_model", rows: [{ measure: "issued", manual: 90, best: 90, delta: 0, better: "lower" }] },
});

describe("ADR 0058: open_manual_plan", () => {
  let found: string | null = null;
  let running = false;
  beforeEach(() => {
    found = null;
    running = false;
    answer = (c) => {
      if (c.url === "/api/demand/main-app") return { id: "D1" };
      if (c.url.startsWith("/api/demand/preview")) return { default_first: ["B200"] };
      if (c.url === "/api/manual/find") return { session_id: found };
      if (c.url === "/api/manual/start") return { session_id: SID };
      if (c.url.startsWith("/api/manual/status")) return { session_id: SID, running, ready: !running };
      if (c.url.startsWith("/api/manual/session")) return session();
      throw new Error(c.url);
    };
  });

  it("makes the session for the week's inputs as the editor keys them, then shows the days, lines and methods", async () => {
    const r = await tool("open_manual_plan").run({ first: ["A100"] }, ctx);
    const start = calls.find((c) => c.url === "/api/manual/start");
    expect(start?.body).toEqual({ demand_id: "D1", start_date: "2026-12-13", first: ["A100"], tracker_id: null, lead_days: 4, sheet: null, per_day_units: null, scenario: null });
    const o = JSON.parse(r.text);
    expect(o).toMatchObject({ session_id: SID, best_method: "by_model", draft: null, methods: { complete_sets: { complete_sets_week: 18 } } });
    expect(o.order_lines[0]).toMatchObject({ model: "A100", backlog: true });
    expect(calls.some((c) => c.url.startsWith("/api/demand/preview"))).toBe(false);
  });
  it("takes the editor's models first from the demand when none are asked, so the editor finds the same session", async () => {
    await tool("open_manual_plan").run({}, ctx);
    expect(calls.find((c) => c.url === "/api/manual/find")?.body).toMatchObject({ first: ["B200"] });
  });
  it("finds the session already made, and shows a day of the best method while nothing is saved", async () => {
    found = SID;
    const o = JSON.parse((await tool("open_manual_plan").run({ day: "2026-12-14" }, ctx)).text);
    expect(calls.some((c) => c.url === "/api/manual/start")).toBe(false);
    expect(o.day).toEqual({ from: "by_model (no Day layout saved yet)", date: "2026-12-14", rows: [{ model: "B200", so: "S2", mo: "M2", CF: 5 }], units: { CF: 5, TC: 0, TN: 0, CB: 0 } });
  });
  it("says it is still being prepared when the question must answer", async () => {
    running = true;
    const o = JSON.parse((await tool("open_manual_plan").run({}, { ...ctx, deadline: Date.now() })).text);
    expect(o).toMatchObject({ session_id: SID, preparing: true });
  });
});

describe("edit_day_layout", () => {
  let draft: unknown = null;
  beforeEach(() => {
    draft = null;
    answer = (c) => {
      if (c.url.startsWith("/api/manual/session")) return session(draft);
      if (c.url === "/api/manual/check") return check();
      if (c.url === "/api/manual/save") return { session_id: SID, saved: true };
      throw new Error(c.url);
    };
  });
  const edit = tool("edit_day_layout");
  const parsed = (raw: unknown) => {
    const r = checkToolInput(edit, raw);
    if (!r.ok) throw new Error(r.error);
    return r.input;
  };

  it("applies the edits on the best method while nothing is saved, checks and saves that layout", async () => {
    const input = parsed({ session_id: SID, edits: [{ op: "move", model: "A100", from: "2026-12-13", to: "2026-12-14", units: 4 }], note: "A100 split" });
    const o = JSON.parse((await edit.run(input, ctx)).text);
    const sent = calls.find((c) => c.url === "/api/manual/check")?.body as { layout: Record<string, unknown[]> };
    expect(sent.layout["2026-12-14"]).toEqual([row("B200", "S2", "M2", { CF: 5 }), row("A100", "S1", "M1", { TN: 4, TC: 4 })]);
    expect(calls.find((c) => c.url === "/api/manual/save")?.body).toEqual({ session_id: SID, layout: sent.layout, note: "A100 split" });
    expect(o).toMatchObject({ started_from: "by_model (no Day layout saved yet)", saved: true, check: { ok: true, warnings: 1, issues: ["warning: late one"] } });
  });
  it("starts from the saved Day layout, or from a method when asked", async () => {
    draft = { layout: { "2026-12-14": [row("A100", "S1", "M1", { TN: 10, TC: 10 }), row("B200", "S2", "M2", { CF: 5 })] }, saved: "2026-12-12T10:00:00", note: "" };
    await edit.run(parsed({ session_id: SID, edits: [{ op: "first", model: "B200", day: "2026-12-14" }] }), ctx);
    const sent = calls.find((c) => c.url === "/api/manual/check")?.body as { layout: Record<string, { model: string }[]> };
    expect(sent.layout["2026-12-14"].map((r) => r.model)).toEqual(["B200", "A100"]);
    calls = [];
    expect(JSON.parse((await edit.run(parsed({ session_id: SID, base: "complete_sets" }), ctx)).text).started_from).toBe("complete_sets");
  });
  it("never writes over a layout the editor saved while the edit was checked", async () => {
    let reads = 0;
    answer = (c) => {
      if (c.url.startsWith("/api/manual/session")) return session(reads++ ? { layout: {}, saved: "2026-12-12T10:05:00", note: "" } : null);
      if (c.url === "/api/manual/check") return check();
      throw new Error(c.url);
    };
    const r = await edit.run(parsed({ session_id: SID, edits: [{ op: "move_day", from: "2026-12-13", to: "2026-12-14" }] }), ctx);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/saved in the Manual editor/);
    expect(calls.some((c) => c.url === "/api/manual/save")).toBe(false);
  });
  it("refuses a method the session did not plan, and a field the edit does not take", async () => {
    expect((await edit.run(parsed({ session_id: SID, base: "least_scrap" }), ctx)).text).toBe("Nothing changed: This Manual plan has no least_scrap plan to start from (it has by_model, complete_sets).");
    expect(checkToolInput(edit, { session_id: SID, edits: [{ op: "set", model: "A100", day: "2026-12-13", units: 5, CF: 2 }] })).toEqual({ ok: false, error: "Edit 1 (set) does not take units (it takes model, so, mo, day, CF, TC, TN, CB)." });
  });
  it("refuses an edit that cannot apply, or one missing its fields, and sends nothing", async () => {
    const r = await edit.run(parsed({ session_id: SID, edits: [{ op: "move", model: "A100", from: "2026-12-13", to: "2026-12-14", units: 30 }] }), ctx);
    expect(r).toEqual({ ok: false, text: "Nothing changed: A100 SO S1 MO M1 has only 10 TC, 10 TN on 2026-12-13, not 30." });
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    expect(checkToolInput(edit, { session_id: SID, edits: [{ op: "set", model: "A100", day: "2026-12-13" }] })).toEqual({ ok: false, error: "Edit 1 (set) needs the units of at least one of CF, TC, TN, CB." });
    expect(checkToolInput(edit, { session_id: SID, edits: [{ op: "move_day", from: "2026-12-13" }] })).toEqual({ ok: false, error: "Edit 1 (move_day) needs to." });
  });
});

describe("propose_build_manual_plan", () => {
  const layout = { "2026-12-13": [row("A100", "S1", "M1", { TN: 10, TC: 10 })], "2026-12-14": [row("B200", "S2", "M2", { CF: 5 })] };
  let draft: { layout: unknown; saved: string; note: string } | null;
  let errors = 0;
  let demand = "D1";
  beforeEach(() => {
    draft = { layout, saved: "2026-12-12T10:00:00", note: "" };
    errors = 0;
    demand = "D1";
    answer = (c) => {
      if (c.url === "/api/busy") return { run: false };
      if (c.url === "/api/demand/main-app") return { id: demand };
      if (c.url.startsWith("/api/manual/session")) return session(draft);
      if (c.url === "/api/manual/check") return check(errors);
      if (c.url === "/api/run/start") return { run_id: "R20261212-101500" };
      throw new Error(c.url);
    };
  });
  const build = action("propose_build_manual_plan");

  it("is refused with nothing saved, a changed week plan, or a layout that breaks a hard rule", async () => {
    draft = null;
    expect(await build.prepare({ session_id: SID }, ctx)).toMatch(/no saved Day layout/);
    draft = { layout, saved: "2026-12-12T10:00:00", note: "" };
    demand = "D2";
    expect(await build.prepare({ session_id: SID }, ctx)).toMatch(/Orders changed/);
    demand = "D1";
    errors = 2;
    expect(await build.prepare({ session_id: SID }, ctx)).toBe("The Day layout breaks 2 hard rule(s), so it cannot be built: missing 0 | missing 1");
  });
  it("makes a card on the check's numbers, valid while the layout is the same, out of date once it changed", async () => {
    draft = { layout: { ...layout, "2026-12-15": [row("B200", "S2", "M2", { CF: 0 })] }, saved: "2026-12-12T10:00:00", note: "" };
    const p = (await build.prepare({ session_id: SID }, ctx)) as Proposal;
    expect(p.title).toBe("Build the plan from your Day layout — 2 days");
    expect(p.changes.find((c) => c.label === "Sheets (estimate)")?.after).toBe("90");
    draft = { layout, saved: "2026-12-12T11:00:00", note: "" };
    expect(await build.recheck({ session_id: SID }, p.snapshot)).toBeNull();
    draft = { layout: { "2026-12-13": layout["2026-12-13"] }, saved: "2026-12-12T11:05:00", note: "" };
    expect(await build.recheck({ session_id: SID }, p.snapshot)).toMatch(/changed/);
  });
  it("approved, starts one Manual build on the session's inputs with the layout, without nesting", async () => {
    const p = (await build.prepare({ session_id: SID }, ctx)) as Proposal;
    expect(await build.execute({ session_id: SID }, ctx.user, p.snapshot)).toContain("R20261212-101500");
    expect(calls.find((c) => c.url === "/api/run/start")?.body).toEqual({
      demand_id: "D1", mode: "auto", per_day: 0, start_date: "2026-12-13", first: [], weights: "balanced", tracker_id: null, lead_days: 4, sheet: null,
      per_day_units: null, scenario: null, nest_settings: null, nesting: false, plan_method: "manual", nest_method: "repeat_fill", manual_days: layout,
    });
  });
});

describe("propose_batch_sizes and propose_nest_days", () => {
  const path = "90_Plans/TX_APP_2026-12-12_101500_w50/Cutting_Plan_TX_W50.xlsx";
  let mtime = 1_700_000_000;
  beforeEach(() => {
    mtime = 1_700_000_000;
    answer = (c) => {
      if (c.url === "/api/busy") return { run: false };
      if (c.url === "/api/plans") return [{ name: "W50", path, mtime, app_run: true }];
      if (c.url.startsWith("/api/plan/batch?")) return { available: true, models: [{ model: "A100", units: 20, best_k: 10, used_k: 10, options: [] }] };
      if (c.url === "/api/plan/batch") return { run_id: "R1" };
      if (c.url.startsWith("/api/plan?")) return { days: ["13-Dec Sun", "14-Dec Mon"] };
      if (c.url === "/api/plan/nest") return { run_id: "R2" };
      throw new Error(c.url);
    };
  });

  it("batch: a model not in the plan or a size above its units is refused; approved, the picks go as one object", async () => {
    const batch = action("propose_batch_sizes");
    expect(await batch.prepare({ path, picks: [{ model: "Z9", k: 5 }] }, ctx)).toMatch(/not a model/);
    expect(await batch.prepare({ path, picks: [{ model: "A100", k: 25 }] }, ctx)).toMatch(/1 to 20/);
    const p = (await batch.prepare({ path, picks: [{ model: "A100", k: 5 }] }, ctx)) as Proposal;
    expect(p.changes).toEqual([{ label: "A100", before: "10", after: "5" }]);
    await batch.execute({ path, picks: [{ model: "A100", k: 5 }] }, ctx.user, p.snapshot);
    expect(calls.find((c) => c.url === "/api/plan/batch")?.body).toEqual({ path, picks: { A100: 5 } });
    mtime = 1_700_000_500;
    expect(await batch.recheck({ path }, p.snapshot)).toMatch(/built again/);
  });
  it("nest: only the plan's own days; approved, the days and the method go to Generate nesting", async () => {
    const nest = action("propose_nest_days");
    expect(await nest.prepare({ path, days: ["2026-12-15"] }, ctx)).toMatch(/2026-12-15 is not a day of this plan/);
    const p = (await nest.prepare({ path, days: ["2026-12-13"], nest_method: "operator" }, ctx)) as Proposal;
    expect(p.title).toBe("Nest 2026-12-13 of W50");
    await nest.execute({ path, days: ["2026-12-13"], nest_method: "operator" }, ctx.user, p.snapshot);
    expect(calls.find((c) => c.url === "/api/plan/nest")?.body).toEqual({ path, days: ["2026-12-13"], nest_method: "operator" });
  });
});
