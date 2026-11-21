import { describe, expect, it } from "vitest";
import {
  DASHBOARD_LIMITS, DASHBOARD_PAGES, EMPTY_SPEC, applyDashboardOps, customChartSource, dashboardPage, dashboardPageOfPath, dashboardView, fillSql, groupOrder, groupsOf, customChartRows, defaultsHref, opProblem, readDashboardSpec, sectionOrder, widgetDef,
  type DashboardSpec, type PageDef, type WidgetDef, type WidgetKind,
} from "./dashboardLayout";

// The dashboards' layout: the catalogue's ids are sound, a stored layout is
// read defensively, the assistant's operations apply and say what changed,
// a group draws in the order kept, and a custom chart's query and rows
// become the chat's chart.

// the old home dashboard's catalogue, kept as a fixture: a page with
// sections, groups and filters to exercise the layout's rules on
const w = (id: string, label: string, kind: WidgetKind = "chart"): WidgetDef => ({ id, label, kind });
const tile = (id: string, label: string) => w(id, label, "tile");
const home: PageDef = {
    page: "closeout" as const, path: "/", label: "Planning & Production (home)",
    sections: [
      { id: "plant", label: "The plant's totals (under All)", groups: [
        { id: "plant.tiles", label: "Tiles", widgets: [tile("plant.hours", "Std-h left this month — plant"), tile("plant.people", "People to add — plant")] },
      ] },
      { id: "tr", label: "Transformers", groups: [
        { id: "tr.strip", label: "Data strip", widgets: [w("tr.quality", "What the figures rest on", "strip")] },
        { id: "tr.tiles", label: "Tiles", widgets: [tile("tr.ontime", "Plan on its date"), tile("tr.behind", "Lines behind"), tile("tr.hours", "Work hours left"), tile("tr.coverage", "Welding covered"), tile("tr.capacity", "Capacity short"), tile("tr.people", "People to add")] },
        { id: "tr.charts", label: "Charts", widgets: [w("tr.byDay", "Planned against achieved, by due day"), w("tr.load", "Load against capacity"), w("tr.wip", "Where does the work wait?"), w("tr.pace", "Is the month on pace?"), w("tr.manpower", "Do we have the people?"), w("tr.atRisk", "At risk — the lines that will not make their date", "table")] },
      ] },
      { id: "lv", label: "LV panels", groups: [
        { id: "lv.strip", label: "Data strip", widgets: [w("lv.quality", "What the figures rest on", "strip")] },
        { id: "lv.tiles", label: "Tiles", widgets: [tile("lv.planned", "Panels this month"), tile("lv.painted", "Painted"), tile("lv.remaining", "Left to paint"), tile("lv.pace", "Done against time gone"), tile("lv.urgent", "Urgent orders short"), tile("lv.people", "People to add")] },
        { id: "lv.charts", label: "Charts", widgets: [w("lv.byStage", "Planned against achieved, by stage"), w("lv.wip", "Where does the work wait?"), w("lv.manpower", "Do we have the people?"), w("lv.stages", "The stages day by day (without the floor's figures)", "table"), w("lv.atRisk", "At risk — the panels' orders still short", "table")] },
      ] },
      { id: "floor", label: "Production", groups: [
        { id: "floor.tiles", label: "Tiles", widgets: [tile("floor.earned", "Earned standard hours"), tile("floor.booked", "Booked man-hours"), tile("floor.efficiency", "Efficiency"), tile("floor.stdpd", "Std-h a person-day"), tile("floor.attendance", "Attendance"), tile("floor.overtime", "Overtime share")] },
        { id: "floor.charts", label: "Charts", widgets: [w("floor.daily", "Earned against booked, day by day"), w("floor.heat", "Did each unit work at the standard?"), w("floor.volume", "What was made each day?"), w("floor.attendanceChart", "Who came, and on which shift?"), w("floor.losses", "Where did the hours go?"), w("floor.shifts", "Day or night: which shift works at the standard?", "table"), w("floor.depts", "Department by department", "table")] },
        { id: "floor.more", label: "More", widgets: [w("floor.byType", "Output by type"), w("floor.trend", "Is the floor getting faster?"), w("floor.stops", "What stopped the machines?"), w("floor.extras", "Stops and quality", "table")] },
      ] },
    ],
    filters: [
      { id: "scope", label: "Line (All | Transformers | LV Panels)", key: "scope", values: ["TR", "LV"] },
      { id: "dept", label: "Department" },
      { id: "plan", label: "TR plan" },
      { id: "item", label: "TR component", key: "item", values: ["CF", "TC", "TN", "CB", "AR", "MB"] },
      { id: "q", label: "MO / BOM / SOI search" },
      { id: "family", label: "LV family", key: "family", values: ["panels", "mb"] },
      { id: "period", label: "The floor's period" },
    ],
  };
const ok = (r: ReturnType<typeof applyDashboardOps>) => { if ("error" in r) throw new Error(r.error); return r; };

describe("the catalogue", () => {
  it("gives every page, section, group and widget an id of its own, and finds a page by its path", () => {
    const ids = new Set<string>();
    for (const page of DASHBOARD_PAGES) {
      expect(page.sections.length).toBeGreaterThan(0);
      // a section's id is the page's own; a group's and a widget's name their page
      expect(new Set(page.sections.map((s) => s.id)).size).toBe(page.sections.length);
      for (const { group } of groupsOf(page)) {
        for (const id of [group.id, ...group.widgets.map((w) => w.id)]) {
          expect(ids.has(id), `${id} twice on ${page.page}`).toBe(false);
          ids.add(id);
        }
        expect(group.widgets.length).toBeGreaterThan(0);
      }
      expect(dashboardPageOfPath(page.path)).toBe(page.page);
    }
    expect(dashboardPageOfPath("/tracker")).toBeNull();
    expect(widgetDef(home, "tr.byDay")?.group.id).toBe("tr.charts");
  });
});

describe("reading a stored layout", () => {
  it("keeps what is the page's and drops the rest", () => {
    const spec = readDashboardSpec({
      hidden: ["tr.byDay", "nope", 3],
      order: { "tr.charts": ["tr.atRisk", "ghost", "tr.byDay"], "no.group": ["tr.byDay"] },
      custom: [{ id: "stops", group: "tr.charts", title: "Stops", sql: "SELECT 1", chart: { type: "bar", data: [1], title: "x" } }, { id: "tr.byDay", group: "tr.charts", title: "clash", sql: "SELECT 1", chart: { type: "bar" } }, { id: "bad", group: "tr.charts", title: "no chart", sql: "SELECT 1" }],
      sections: { hidden: ["lv", "x"], order: ["floor"] },
      filters: { hidden: ["family", "zzz"], defaults: { scope: "TR", item: "XX", dept: "Welding" } },
    }, home);
    expect(spec.hidden).toEqual(["tr.byDay"]);
    expect(spec.order).toEqual({ "tr.charts": ["tr.atRisk", "tr.byDay"] });
    expect(spec.custom).toEqual([{ id: "stops", group: "tr.charts", title: "Stops", about: "", sql: "SELECT 1", chart: { type: "bar" }, span: "half" }]);
    expect(spec.sections).toEqual({ hidden: ["lv"], order: ["floor"] });
    expect(spec.filters).toEqual({ hidden: ["family"], defaults: { scope: "TR" } });
    expect(readDashboardSpec(null, home)).toBe(EMPTY_SPEC);
  });

  it("turns a combo's kinds into the chart's series objects", () => {
    const spec = readDashboardSpec({ custom: [{ id: "c", group: "tr.charts", title: "C", sql: "SELECT 1", chart: { type: "combo", kinds: [{ key: "Plan", kind: "line" }], series: ["Done", "Plan"] } }] }, home);
    expect(spec.custom[0].chart).toEqual({ type: "combo", series: [{ key: "Done", kind: undefined }, { key: "Plan", kind: "line" }] });
  });
});

describe("the order drawn", () => {
  it("draws a group in the order kept, the rest after in their own order, the hidden ones out — custom charts among them", () => {
    const spec: DashboardSpec = { ...EMPTY_SPEC, hidden: ["tr.wip"], order: { "tr.charts": ["tr.atRisk", "mine"] }, custom: [{ id: "mine", group: "tr.charts", title: "Mine", about: "", sql: "SELECT 1", chart: { type: "bar" }, span: "half" }] };
    expect(groupOrder(spec, home, "tr.charts")).toEqual(["tr.atRisk", "mine", "tr.byDay", "tr.load", "tr.pace", "tr.manpower"]);
    expect(groupOrder(EMPTY_SPEC, home, "tr.tiles")).toEqual(["tr.ontime", "tr.behind", "tr.hours", "tr.coverage", "tr.capacity", "tr.people"]);
    expect(groupOrder(EMPTY_SPEC, home, "nope")).toEqual([]);
  });

  it("orders the sections, and sends a fresh open to the filters' defaults as an explicit address", () => {
    const spec: DashboardSpec = { ...EMPTY_SPEC, sections: { hidden: ["plant"], order: ["floor"] }, filters: { hidden: [], defaults: { scope: "TR", item: "TN" } } };
    expect(sectionOrder(spec, home)).toEqual(["floor", "tr", "lv"]);
    // a bare address goes to the defaults; one with any filter in it (an "All" link writes one) stays
    expect(defaultsHref({}, spec, home)).toBe("/?scope=TR&item=TN");
    expect(defaultsHref({ scope: "all" }, spec, home)).toBeNull();
    expect(defaultsHref({}, EMPTY_SPEC, home)).toBeNull();
  });
});

describe("the assistant's operations", () => {
  it("hides, shows and moves widgets, and says what changed", () => {
    const r = ok(applyDashboardOps(EMPTY_SPEC, [{ op: "hide_widget", id: "tr.wip" }, { op: "move_widget", id: "tr.atRisk", position: "start" }, { op: "move_widget", id: "tr.pace", before: "tr.load" }], home));
    expect(r.spec.hidden).toEqual(["tr.wip"]);
    expect(groupOrder(r.spec, home, "tr.charts")).toEqual(["tr.atRisk", "tr.byDay", "tr.pace", "tr.load", "tr.manpower"]);
    expect(r.changes.map((c) => c.label)).toEqual(["Where does the work wait?", "At risk — the lines that will not make their date", "Is the month on pace?"]);
    expect(ok(applyDashboardOps(r.spec, [{ op: "show_widget", id: "tr.wip" }], home)).spec.hidden).toEqual([]);
  });

  it("refuses what is not there, a built-in moved to another group, and a change that changes nothing", () => {
    expect(applyDashboardOps(EMPTY_SPEC, [{ op: "hide_widget", id: "nope" }], home)).toMatchObject({ error: expect.stringContaining('No widget "nope"') });
    expect(applyDashboardOps(EMPTY_SPEC, [{ op: "move_widget", id: "tr.byDay", group: "lv.charts" }], home)).toMatchObject({ error: expect.stringContaining("stays in its group") });
    expect(applyDashboardOps(EMPTY_SPEC, [{ op: "show_widget", id: "tr.byDay" }], home)).toMatchObject({ error: expect.stringContaining("Nothing would change") });
    expect(applyDashboardOps(EMPTY_SPEC, [{ op: "move_widget", id: "tr.pace", before: "lv.wip" }], home)).toMatchObject({ error: expect.stringContaining('No widget "lv.wip" in tr.charts') });
    expect(applyDashboardOps(EMPTY_SPEC, [{ op: "hide_section", id: "main" }], dashboardPage("closeout"))).toMatchObject({ error: expect.stringContaining("has one section") });
  });

  it("names what an operation is missing before anything is applied", () => {
    expect(opProblem({ op: "add_chart", title: "T" } as never)).toBe("add_chart needs group.");
    expect(opProblem({ op: "set_filter_default", id: "scope" } as never)).toContain("needs value");
    expect(opProblem({ op: "hide_widget", id: "" } as never)).toBe("hide_widget needs id.");
    expect(opProblem({ op: "reset" })).toBeNull();
  });

  it("adds, edits, moves and removes the assistant's own charts, their ids made from the title and kept apart", () => {
    const add = { op: "add_chart" as const, group: "tr.charts", title: "Stops by machine", sql: "SELECT m, h FROM x", chart: { type: "bar", unit: "h" } };
    const r1 = ok(applyDashboardOps(EMPTY_SPEC, [add, add], home));
    expect(r1.spec.custom.map((c) => c.id)).toEqual(["stops-by-machine", "stops-by-machine-2"]);
    expect(r1.changes[0]).toEqual({ label: "Stops by machine", before: "—", after: "a bar chart in tr.charts (half)" });
    const r2 = ok(applyDashboardOps(r1.spec, [{ op: "move_widget", id: "stops-by-machine", group: "floor.charts", position: "start" }, { op: "edit_chart", id: "stops-by-machine-2", sql: "SELECT 2", span: "full" }, { op: "hide_widget", id: "stops-by-machine-2" }], home));
    expect(r2.spec.custom).toHaveLength(1);
    expect(r2.spec.custom[0].group).toBe("floor.charts");
    expect(groupOrder(r2.spec, home, "floor.charts")[0]).toBe("stops-by-machine");
    expect(applyDashboardOps(r2.spec, [{ op: "remove_chart", id: "stops-by-machine" }], home)).toMatchObject({ spec: { custom: [] } });
    expect(applyDashboardOps(EMPTY_SPEC, [{ ...add, group: "nope" }], home)).toMatchObject({ error: expect.stringContaining('No group "nope"') });
    const full = { ...EMPTY_SPEC, custom: Array.from({ length: DASHBOARD_LIMITS.customPerPage }, (_, k) => ({ id: `c${k}`, group: "tr.charts", title: `C${k}`, about: "", sql: "SELECT 1", chart: { type: "bar" }, span: "half" as const })) };
    expect(applyDashboardOps(full, [add], home)).toMatchObject({ error: expect.stringContaining("already") });
  });

  it("hides and moves sections, hides filters and sets their defaults within their values, and resets", () => {
    const r = ok(applyDashboardOps(EMPTY_SPEC, [{ op: "hide_section", id: "plant" }, { op: "move_section", id: "floor", position: "start" }, { op: "hide_filter", id: "family" }, { op: "set_filter_default", id: "scope", value: "TR" }], home));
    expect(sectionOrder(r.spec, home)).toEqual(["floor", "tr", "lv"]);
    expect(r.spec.filters).toEqual({ hidden: ["family"], defaults: { scope: "TR" } });
    expect(applyDashboardOps(r.spec, [{ op: "set_filter_default", id: "scope", value: "XX" }], home)).toMatchObject({ error: expect.stringContaining("one of TR, LV") });
    expect(applyDashboardOps(r.spec, [{ op: "set_filter_default", id: "q", value: "x" }], home)).toMatchObject({ error: expect.stringContaining("takes no default") });
    const reset = ok(applyDashboardOps(r.spec, [{ op: "reset" }], home));
    expect(reset.spec).toEqual(EMPTY_SPEC);
  });
});

describe("what the assistant reads", () => {
  it("lists every section, group and widget with whether it shows, the custom charts with their query, and the filters", () => {
    const spec: DashboardSpec = { ...EMPTY_SPEC, hidden: ["tr.wip"], custom: [{ id: "mine", group: "tr.charts", title: "Mine", about: "a", sql: "SELECT 1", chart: { type: "bar" }, span: "full" }], filters: { hidden: ["q"], defaults: { scope: "LV" } } };
    const v = dashboardView(spec, home);
    const tr = v.sections.find((s) => s.id === "tr")!;
    const charts = tr.groups.find((g) => g.id === "tr.charts")!;
    expect(charts.widgets.find((w) => w.id === "tr.wip")).toMatchObject({ shown: false, kind: "chart" });
    expect(charts.widgets.at(-1)).toMatchObject({ id: "mine", kind: "custom chart", sql: "SELECT 1", span: "full" });
    expect(v.filters.find((f) => f.id === "scope")).toMatchObject({ shown: true, default: "LV", values: ["TR", "LV"] });
    expect(v.filters.find((f) => f.id === "q")).toMatchObject({ shown: false });
  });
});

describe("a custom chart's query and rows", () => {
  it("fills the placeholders as quoted literals, never SQL, and empties what the page has not", () => {
    expect(fillSql("SELECT * FROM t WHERE d >= {{from}} AND d <= {{ to }} AND ({{dept}} = '' OR dept = {{dept}}) AND line = {{line}} AND x = {{nope}}", { from: "2026-11-01", to: "bad", dept: "O'Brien", line: "XX" }))
      .toBe("SELECT * FROM t WHERE d >= '2026-11-01' AND d <= '' AND ('O''Brien' = '' OR dept = 'O''Brien') AND line = '' AND x = {{nope}}");
  });

  it("makes the chat's chart JSON of the rows: the first column the name, or the one the chart names", () => {
    const c = { id: "c", group: "tr.charts", title: "T", about: "", sql: "", chart: { type: "bar", unit: "h" }, span: "half" as const };
    const src = JSON.parse(customChartSource(c, [{ machine: "L2", hours: 3 }, { machine: "L3", hours: 1 }]));
    expect(src).toEqual({ type: "bar", unit: "h", title: "T", x: "name", data: [{ machine: "L2", hours: 3, name: "L2" }, { machine: "L3", hours: 1, name: "L3" }] });
    const named = JSON.parse(customChartSource({ ...c, chart: { type: "line", x: "day" } }, [{ n: 1, day: "2026-11-01" }]));
    expect(named.data).toEqual([{ n: 1, day: "2026-11-01", name: "2026-11-01" }]);
    expect(customChartSource(c, []).includes('"data":[]')).toBe(true);
  });

  it("reads the drawn chart's rows back for the card's table", () => {
    expect(customChartRows(JSON.stringify({ type: "bar", unit: "h", data: [{ name: "L2", hours: 3 }, { name: "L3", hours: 1 }] }))).toEqual([{ name: "L2", hours: 3 }, { name: "L3", hours: 1 }]);
    expect(customChartRows("not json")).toEqual([]);
  });
});
