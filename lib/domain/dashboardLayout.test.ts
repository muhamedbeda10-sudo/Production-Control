import { describe, expect, it } from "vitest";
import { DASHBOARD_PAGES, EMPTY_SPEC, customChartSource, dashboardPage, dashboardPageOfPath, fillSql, groupOrder, groupsOf, customChartRows, defaultsHref, readDashboardSpec, sectionOrder, widgetDef, type DashboardSpec } from "./dashboardLayout";

// The dashboards' layout: the catalogue's ids are sound, a stored layout is
// read defensively, the assistant's operations apply and say what changed,
// a group draws in the order kept, and a custom chart's query and rows
// become the chat's chart.

const home = dashboardPage("home");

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
