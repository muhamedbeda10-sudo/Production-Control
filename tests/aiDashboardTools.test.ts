import { beforeEach, describe, expect, it, vi } from "vitest";

// The dashboards through the assistant: the layout read with its ids, an
// edit described as what changes (a new chart's query run once to check it
// draws), saved for everyone when approved, and put back on undo.

const h = vi.hoisted(() => ({
  prisma: { dashboardLayout: { findUnique: vi.fn(), upsert: vi.fn() } },
  runAiRows: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/ai/reader", () => ({ runAiRows: h.runAiRows }));

import type { User } from "@prisma/client";
import { checkToolInput, toolsFor } from "@/lib/server/ai/tools";
import { editDashboardTool, getDashboardLayoutTool, restoreDashboardTool } from "@/lib/server/ai/tools/dashboards";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const user = { id: 1, name: "Mohamed", isAdmin: true, isOwner: true, perms: "ai.act.dashboards" } as unknown as User;
const ctx = (o: Partial<ToolCtx> = {}): ToolCtx => ({ user, hidden: new Set(), now: new Date("2026-11-03T08:00:00Z"), todayISO: "2026-11-03", conversationId: 1, automationId: null, page: { path: "/dashboards/closeout", filters: {} }, ...o });
const json = (r: { text: string }) => JSON.parse(r.text);

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.dashboardLayout.findUnique.mockResolvedValue(null);
  h.prisma.dashboardLayout.upsert.mockResolvedValue({});
  h.runAiRows.mockResolvedValue({ ok: true, rows: [{ machine: "L2", hours: 3 }], truncated: false });
});

describe("get_dashboard_layout", () => {
  it("reads the open page's layout with every id, or the page named", async () => {
    const r = await getDashboardLayoutTool.run({}, ctx());
    expect(r.ok).toBe(true);
    const v = json(r);
    expect(v.page).toBe("closeout");
    expect(v.sections.map((s: { id: string }) => s.id)).toEqual(["main"]);
    expect(v.sections[0].groups.find((g: { id: string }) => g.id === "closeout.charts").widgets[0]).toMatchObject({ id: "closeout.products", shown: true });
    expect(json(await getDashboardLayoutTool.run({ page: "closeout" }, ctx({ page: null }))).page).toBe("closeout");
    // the old home dashboard is gone: nothing to arrange on the home page
    expect((await getDashboardLayoutTool.run({}, ctx({ page: { path: "/", filters: {} } }))).text).toContain("Which dashboard?");
  });

  it("asks which page when none is open, and keeps a hidden screen's page closed", async () => {
    expect((await getDashboardLayoutTool.run({}, ctx({ page: { path: "/tracker", filters: {} } }))).text).toContain("Which dashboard?");
    expect((await getDashboardLayoutTool.run({ page: "closeout" }, ctx({ hidden: new Set(["closeout"]) }))).text).toContain("not opened");
  });
});

describe("edit_dashboard", () => {
  it("is offered with the dashboards key, its input checked", () => {
    expect(toolsFor(user, { hidden: new Set(), actionsPaused: false }).some((t) => t.name === "edit_dashboard")).toBe(true);
    // without the key, the layout is still read, never changed; the undo is the app's own, never offered
    const without = toolsFor({ ...user, perms: "" } as User, { hidden: new Set(), actionsPaused: false }).map((t) => t.name);
    expect(without).toContain("get_dashboard_layout");
    expect(without).not.toContain("edit_dashboard");
    expect(toolsFor(user, { hidden: new Set(), actionsPaused: false }).map((t) => t.name)).not.toContain("restore_dashboard");
    expect(checkToolInput(editDashboardTool, { ops: [{ op: "hide_widget", id: "closeout.totals" }] }).ok).toBe(true);
    expect(checkToolInput(editDashboardTool, { ops: [{ op: "add_chart", id: "x", group: "closeout.charts", title: "T", sql: "SELECT 1", chart: { type: "bar", bogus: 1 } }] }).ok).toBe(false);
    expect(checkToolInput(editDashboardTool, { ops: [] }).ok).toBe(false);
    expect(checkToolInput(editDashboardTool, { ops: [{ op: "add_chart", title: "T" }] })).toMatchObject({ ok: false, error: expect.stringContaining("add_chart needs group") });
    // everyone's screen: it waits for the person whatever they opted into
    expect(editDashboardTool.risk).toBe("high");
  });

  it("describes what changes, runs a new chart's query once, and saves for everyone with the undo", async () => {
    const i = { ops: [{ op: "hide_widget" as const, id: "closeout.totals" }, { op: "add_chart" as const, group: "closeout.charts", title: "Stops by machine", sql: "SELECT machine, hours FROM x WHERE d >= {{from}}", chart: { type: "bar", unit: "h" } }] };
    const d = await editDashboardTool.describe(i, ctx());
    expect(d).toMatchObject({ title: "Arrange Closed dashboard", changes: [{ label: "Totals per product", after: "hidden" }, { label: "Stops by machine" }], snapshot: { page: "closeout", stamp: null } });
    // the query is checked as the page will run it: with the filters, and with every placeholder ''
    expect(h.runAiRows).toHaveBeenCalledTimes(2);
    expect(h.runAiRows.mock.calls[0][0]).toContain("d >= '2026-11-03'");
    expect(h.runAiRows.mock.calls[1][0]).toContain("d >= ''");
    const r = await editDashboardTool.execute(i, ctx());
    expect(r.ok).toBe(true);
    const saved = h.prisma.dashboardLayout.upsert.mock.calls[0][0];
    expect(saved.where).toEqual({ page: "closeout" });
    expect(saved.create.spec).toMatchObject({ hidden: ["closeout.totals"], custom: [{ id: "stops-by-machine", group: "closeout.charts", chart: { type: "bar", unit: "h" } }] });
    expect(saved.create.updatedBy).toBe("Mohamed");
    expect(h.revalidatePath).toHaveBeenCalledWith("/dashboards/closeout");
    expect(r.undo).toEqual({ tool: "restore_dashboard", input: { page: "closeout", spec: expect.stringContaining('"hidden":[]') } });
  });

  it("refuses a chart whose query does not run, and an edit that changes nothing", async () => {
    h.runAiRows.mockResolvedValue({ ok: false, error: "relation x does not exist" });
    expect(await editDashboardTool.describe({ ops: [{ op: "add_chart", group: "closeout.charts", title: "T", sql: "SELECT 1 FROM x", chart: { type: "bar" } }] }, ctx())).toMatchObject({ error: expect.stringContaining("relation x does not exist") });
    expect(await editDashboardTool.describe({ ops: [{ op: "show_widget", id: "closeout.totals" }] }, ctx())).toMatchObject({ error: expect.stringContaining("Nothing would change") });
  });

  it("puts the old layout back on undo", async () => {
    const r = await restoreDashboardTool.execute({ page: "closeout", spec: JSON.stringify({ hidden: ["closeout.perDay"], custom: [], order: {}, sections: { hidden: [], order: [] }, filters: { hidden: [], defaults: {} } }) }, ctx());
    expect(r.ok).toBe(true);
    expect(h.prisma.dashboardLayout.upsert.mock.calls[0][0].update.spec).toMatchObject({ hidden: ["closeout.perDay"] });
    expect(await restoreDashboardTool.execute({ page: "closeout", spec: "{" }, ctx())).toMatchObject({ ok: false });
  });
});
