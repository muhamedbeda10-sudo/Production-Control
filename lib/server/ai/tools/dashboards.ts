import "server-only";
import { aiClosedTables } from "@/lib/server/aiClosedTables";
import { revalidatePath } from "next/cache";
import { getDashboardRow, getDashboardSpec, runCustomChart, saveDashboardSpec } from "@/lib/server/dashboardLayout";
import { canSeePath } from "@/lib/domain/tabs";
import { DASHBOARD_LIMITS, DASHBOARD_PAGE_IDS, SQL_PLACEHOLDERS, applyDashboardOps, dashboardPage, dashboardPageOfPath, dashboardView, isDashboardPage, opProblem, readDashboardSpec, type DashboardOp, type DashboardPage, type DashboardSpec, type PageDef } from "@/lib/domain/dashboardLayout";
import type { AiChange } from "@/lib/domain/aiActions";
import type { ReadTool, ToolCtx, WriteTool } from "./types";

// The dashboards' layout through the assistant (lib/domain/dashboardLayout.ts):
// read what a page draws and how it is arranged, then arrange it — hide,
// show and move tiles and charts, add a chart of the assistant's own from a
// query, hide filters and set their defaults. The layout is the plant's (one
// for everyone), so a change waits for approval like any other and can be
// undone: the old layout is put back.

const PAGE_LIST = DASHBOARD_PAGE_IDS.map((p) => `${p} (${dashboardPage(p).path})`).join(", ");
const PAGE = { type: "string" as const, enum: DASHBOARD_PAGE_IDS, description: `Which dashboard: ${PAGE_LIST}. The one the person has open when left out.` };

/** The page asked for, or the one open — null when neither names a dashboard. */
function pageOf(i: { page?: string }, ctx: ToolCtx): DashboardPage | null {
  if (isDashboardPage(i.page)) return i.page;
  return ctx.page ? dashboardPageOfPath(ctx.page.path) : null;
}

const NO_PAGE = `Which dashboard? ${PAGE_LIST} — the person has none open.`;

export const getDashboardLayoutTool: ReadTool<{ page?: string }> = {
  kind: "read",
  name: "get_dashboard_layout",
  title: "Reading the dashboard's layout",
  cacheable: true,
  description:
    "How a dashboard is arranged: its sections, each section's groups (a tile row, a chart grid), every widget by its id — shown or hidden, in the order drawn — the charts the assistant added (with their query and chart options), and the filter controls with their defaults. Read it before edit_dashboard: the ids it needs are these. The figures themselves are the page's own tools (get_kpis, get_floor_performance, the material and consumables tools).",
  schema: { type: "object", properties: { page: PAGE }, additionalProperties: false },
  async run(i, ctx) {
    const page = pageOf(i, ctx);
    if (!page) return { ok: false, text: NO_PAGE };
    const def = dashboardPage(page);
    if (!canSeePath(ctx.hidden, def.path)) return { ok: false, text: `${def.label} is not opened for this person.` };
    const spec = await getDashboardSpec(page);
    return { ok: true, text: JSON.stringify({ ...dashboardView(spec, def), customCharts: `A chart of your own is add_chart: a SELECT (query_database's rules; ${SQL_PLACEHOLDERS.map((p) => `{{${p}}}`).join(", ")} take the page's filters as quoted literals, '' where it has none) whose first column is the name and the other numeric columns the series, drawn by the chat's chart JSON (type, unit, x, series, stacked, horizontal, targets …) without data — the rows are its data.` }) };
  },
};

const ID = { type: "string" as const, minLength: 1, maxLength: DASHBOARD_LIMITS.id };
/** The chart's options as the chat's chart JSON takes them, without its data (lib/domain/aiChart.ts). */
const CHART_SCHEMA = {
  type: "object" as const,
  additionalProperties: false as const,
  required: ["type"],
  description: "add_chart / edit_chart: the chart as the chat's chart JSON without data or title.",
  properties: {
    type: { type: "string" as const, description: "bar, line, area, combo, pie, pareto, kpi, progress, treemap, waterfall, histogram, scatter, heatmap, funnel, gantt, dumbbell, radar, gauge, boxplot, sankey, calendar, control." },
    unit: { type: "string" as const, maxLength: 20 },
    x: { type: "string" as const, maxLength: 80, description: "The column that names each row (the first column when left out)." },
    series: { type: "array" as const, maxItems: 6, items: { type: "string" as const, maxLength: 80 }, description: "The numeric columns to draw, in order (every numeric column when left out)." },
    kinds: { type: "array" as const, maxItems: 6, items: { type: "object" as const, additionalProperties: false as const, required: ["key", "kind"], properties: { key: { type: "string" as const, maxLength: 80 }, kind: { type: "string" as const, enum: ["bar", "line", "area"] } } }, description: "combo: how each series is drawn." },
    stacked: { type: "string" as const, enum: ["normal", "percent"], description: "Stack the series, or as shares of each total." },
    horizontal: { type: "boolean" as const },
    labels: { type: "boolean" as const, description: "false to leave the values off the marks." },
    curve: { type: "string" as const, enum: ["smooth", "linear", "step"] },
    targets: { type: "array" as const, maxItems: 4, items: { type: "object" as const, additionalProperties: false as const, required: ["value"], properties: { value: { type: "number" as const }, label: { type: "string" as const, maxLength: 40 } } } },
    highlight: { type: "array" as const, maxItems: 6, items: { type: "string" as const, maxLength: 80 } },
  },
};
const OP_SCHEMA = {
  type: "object" as const,
  required: ["op"],
  additionalProperties: false as const,
  properties: {
    op: { type: "string" as const, enum: ["hide_widget", "show_widget", "move_widget", "add_chart", "edit_chart", "remove_chart", "hide_section", "show_section", "move_section", "hide_filter", "show_filter", "set_filter_default", "reset"], description: "hide_widget / show_widget a tile or chart (hiding a chart you added removes it); move_widget within its group (before another id, or position start/end) — a chart you added may move to another group; add_chart / edit_chart / remove_chart your own charts; hide_section / show_section / move_section a section; hide_filter / show_filter a filter control; set_filter_default; reset the whole page to how the app draws it." },
    id: { ...ID, description: "The widget, chart, section or filter — get_dashboard_layout's ids. For add_chart, the id to give the chart (made from its title when left out)." },
    group: { ...ID, description: "move_widget / add_chart / edit_chart: the group (get_dashboard_layout's group ids)." },
    before: { ...ID, description: "move_widget / move_section: the id to put it before." },
    position: { type: "string" as const, enum: ["start", "end"], description: "move_widget / move_section: first or last instead of before." },
    title: { type: "string" as const, minLength: 1, maxLength: DASHBOARD_LIMITS.title, description: "add_chart / edit_chart: the card's title, in the person's language." },
    about: { type: "string" as const, maxLength: DASHBOARD_LIMITS.about, description: "add_chart / edit_chart: what it shows and how it is counted, for the card's ⓘ and the assistant's own reading of it." },
    sql: { type: "string" as const, minLength: 1, maxLength: DASHBOARD_LIMITS.sql, description: `add_chart / edit_chart: one SELECT (query_database's rules) — the first column the name (or name it with chart.x), the other numeric columns the series; ${SQL_PLACEHOLDERS.map((p) => `{{${p}}}`).join(", ")} take the page's filters.` },
    chart: CHART_SCHEMA,
    span: { type: "string" as const, enum: ["half", "full"], description: "add_chart / edit_chart: half the width (default) or the full width." },
    value: { type: ["string", "null"] as ["string", "null"], description: "set_filter_default: the value, or null to clear it (the filter's own values — get_dashboard_layout lists them)." },
  },
};

interface EditInput { page?: string; ops: DashboardOp[] }

/** The page an edit names, its layout, and the layout after the edit — or what is wrong. */
/** The edit applied to the page's layout, or why it cannot be: spelled out
 *  (not inferred from the spread) so every TypeScript narrows it the same way. */
type Applied =
  | { error: string }
  | { page: DashboardPage; def: PageDef; before: { spec: DashboardSpec; stamp: string | null }; spec: DashboardSpec; changes: AiChange[] };

async function applied(i: EditInput, ctx: ToolCtx): Promise<Applied> {
  const page = pageOf(i, ctx);
  if (!page) return { error: NO_PAGE };
  const def = dashboardPage(page);
  if (!canSeePath(ctx.hidden, def.path)) return { error: `${def.label} is not opened for this person.` };
  const before = await getDashboardRow(page);
  const r = applyDashboardOps(before.spec, i.ops, def);
  if ("error" in r) return { error: r.error };
  return { page, def, before, spec: r.spec, changes: r.changes };
}

/** A new or changed chart's query is run as the page will run it: with the
 *  filters filled, and with every placeholder '' (a page with no period or
 *  department picked) — it has to draw both ways. */
async function checkNewCharts(spec: DashboardSpec, before: DashboardSpec, ctx: ToolCtx): Promise<string | null> {
  const old = new Map(before.custom.map((c) => [c.id, c]));
  const probes = [["with the page's filters", { from: ctx.todayISO, to: ctx.todayISO, line: ctx.line ?? "", dept: "", item: "" }], ["with no filter picked (every placeholder '')", {}]] as const;
  const problems = await Promise.all(spec.custom.map(async (c) => {
    const was = old.get(c.id);
    if (was && was.sql === c.sql && JSON.stringify(was.chart) === JSON.stringify(c.chart)) return null;
    for (const [how, filters] of probes) {
      const r = await runCustomChart(c, aiClosedTables(ctx.user, ctx.hidden), filters);
      if ("error" in r && !r.error.startsWith("The query returned no rows")) return `The chart "${c.title}" cannot be drawn ${how}: ${r.error} — a placeholder may be '' on the page: write ({{from}} = '' OR day >= {{from}}).`;
    }
    return null;
  }));
  return problems.find((p) => p !== null) ?? null;
}

export const editDashboardTool: WriteTool<EditInput> = {
  kind: "write",
  name: "edit_dashboard",
  title: "Arranging the dashboard",
  area: "dashboards",
  // everyone's screen: it always waits for the person, however small
  risk: "high",
  description:
    "Arrange a dashboard for everyone: hide, show and move its tiles and charts (by get_dashboard_layout's ids), add charts of your own from a query (a SELECT whose rows are the chart's data, with the page's filters as {{from}}, {{to}}, {{line}}, {{dept}}, {{item}}), edit or remove them, hide or reorder sections, hide filter controls and set their defaults, or reset the page. Several operations go in one call. Read get_dashboard_layout first; a new chart's query is run once to check it draws. The change waits for the person's approval and can be undone (the old layout comes back). The figures a page shows never change — only what is drawn and where.",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["ops"],
    properties: {
      page: PAGE,
      ops: { type: "array", minItems: 1, maxItems: DASHBOARD_LIMITS.ops, items: OP_SCHEMA },
    },
  },
  parse(raw) {
    const i = raw as unknown as EditInput;
    for (const [n, op] of i.ops.entries()) {
      const problem = opProblem(op);
      if (problem) return `Operation ${n + 1}: ${problem}`;
    }
    return i;
  },
  async describe(i, ctx) {
    const r = await applied(i, ctx);
    if ("error" in r) return r;
    const problem = await checkNewCharts(r.spec, r.before.spec, ctx);
    if (problem) return { error: problem };
    const n = r.changes.length;
    return {
      title: `Arrange ${r.def.label}`,
      summary: `${n} change${n === 1 ? "" : "s"} to ${r.def.label} (${r.def.path}), for everyone: ${r.changes.map((c) => c.label).slice(0, 4).join(", ")}${n > 4 ? "…" : ""}.`,
      changes: r.changes,
      snapshot: { page: r.page, stamp: r.before.stamp },
    };
  },
  async execute(i, ctx) {
    const r = await applied(i, ctx);
    if ("error" in r) return { ok: false, error: r.error };
    await saveDashboardSpec(r.page, r.spec, ctx.user.name);
    revalidatePath(r.def.path);
    return { ok: true, message: `${r.def.label} is arranged so for everyone — open ${r.def.path} to see it.`, undo: { tool: "restore_dashboard", input: { page: r.page, spec: JSON.stringify(r.before.spec) } } };
  },
};

/** The undo of an edit: the layout as it was. */
export const restoreDashboardTool: WriteTool<{ page: DashboardPage; spec: string }> = {
  kind: "write",
  name: "restore_dashboard",
  title: "Putting the dashboard back",
  internal: true,
  area: "dashboards",
  risk: "low",
  description: "Put a dashboard's layout back as it was before an edit (the undo of edit_dashboard).",
  schema: { type: "object", additionalProperties: false, required: ["page", "spec"], properties: { page: PAGE, spec: { type: "string", description: "The layout as it was, as JSON text." } } },
  async describe(i) {
    if (!isDashboardPage(i.page)) return { error: NO_PAGE };
    const def = dashboardPage(i.page);
    return { title: `Put ${def.label} back`, summary: `${def.label} as it was before the assistant's change.`, changes: [{ label: def.label, before: "as changed", after: "as before" }], snapshot: { page: i.page, stamp: (await getDashboardRow(i.page)).stamp } };
  },
  async execute(i, ctx) {
    if (!isDashboardPage(i.page)) return { ok: false, error: NO_PAGE };
    const def = dashboardPage(i.page);
    let parsed: unknown;
    try {
      parsed = JSON.parse(i.spec);
    } catch {
      return { ok: false, error: "The old layout cannot be read." };
    }
    await saveDashboardSpec(i.page, readDashboardSpec(parsed, def), ctx.user.name);
    revalidatePath(def.path);
    return { ok: true, message: `${def.label} is back as it was.` };
  },
};

export const DASHBOARD_TOOLS = [getDashboardLayoutTool, editDashboardTool, restoreDashboardTool] as const;
