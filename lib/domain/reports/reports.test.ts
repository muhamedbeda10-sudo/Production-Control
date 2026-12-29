import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkReportSpec, checkSlug } from "./check";
import { hrefOf } from "./links";
import { blockViews, runQuery, tableView, type TableView } from "./run";
import { fill, holds } from "./template";
import { totalOf } from "./total";
import { presetLinks, scheduleTimes } from "./presets";
import { DEFAULT_EXCEL_LOOK, accentHex, excelLookOf, zeroFormat } from "./look";
import { fileNameOf, pageFilters, specFor, variantOf } from "./output";
import type { ReportSpec, TableBlock } from "./spec";

// ADR 0107 (#802): a report is a definition kept as data, checked against the catalogue and run by one runner.

const ctx = { day: "2026-12-14", from: "2026-12-14", to: "2026-12-14", shift: "full", shiftLabel: "", month: "", trackerMonth: "", today: "2026-12-15", line: "", slug: "dashboard", page: "main" };
const spec = (blocks: unknown[], extra: Record<string, unknown> = {}) => ({ v: 1, title: "Test", filters: [{ kind: "day" }], pages: [{ id: "main", title: "Main", sections: [{ blocks }] }], ...extra });

describe("ADR 0107: the check lets only the catalogue's names through", () => {
  it.each([["the Dashboard", "20270108090000_report_defs", 1], ["the Production report (#802 part 2)", "20270110100000_production_report", 7]])("%s the migration stores passes the check", (_name, dir, pages) => {
    const sql = readFileSync(new URL(`../../../prisma/migrations/${dir}/migration.sql`, import.meta.url), "utf8");
    const json = sql.slice(sql.indexOf("'{") + 1, sql.lastIndexOf("}'") + 1).replace(/''/g, "'");
    const c = checkReportSpec(JSON.parse(json));
    expect(c.ok ? [] : c.errors).toEqual([]);
    expect(c.ok && c.spec.pages.length).toBe(pages);
    expect(c.ok && c.spec.pages[0].sections.length).toBeGreaterThan(5);
  });

  it("refuses an unknown source, column, link screen, link parameter or key", () => {
    const c = checkReportSpec(spec([
      { kind: "table", query: { source: "salaries" }, columns: [{ field: "x" }] },
      { kind: "table", query: { source: "orders" }, columns: [{ field: "nope" }, { field: "mo", link: { screen: "https://evil" } }, { field: "mo", link: { screen: "trace", sql: "1" } }] },
    ]));
    expect(c.ok).toBe(false);
    const text = c.ok ? "" : c.errors.join("\n");
    expect(text).toMatch(/salaries/);
    expect(text).toMatch(/nope/);
    expect(text).toMatch(/columns\[1\]\.link: "screen" must be one of/);
    expect(text).toMatch(/sql/);
    const odd = checkReportSpec({ ...spec([{ kind: "text", text: "Hi {$day}", script: "alert(1)" }]), extra: 1 });
    expect(odd.ok ? [] : odd.errors).toEqual(['definition: unknown key "extra"', 'pages[0].sections[0].blocks[0]: unknown key "script"']);
  });

  it("a report's word is lower-case letters, digits and -", () => {
    expect(checkSlug("production-report")).toBeNull();
    expect(checkSlug("Production")).not.toBeNull();
    expect(checkSlug("../x")).not.toBeNull();
    expect(checkSlug("catalog")).toMatch(/Reports' own/); // #953: /reports/catalog
  });

  it("#953: the catalog's card is kept in the definition: purpose, audience, kind", () => {
    const c = checkReportSpec(spec([{ kind: "text", text: "Hi" }], { about: "The day's output", audience: " Management ", kind: "send" }));
    expect(c.ok && [c.spec.about, c.spec.audience, c.spec.kind]).toEqual(["The day's output", "Management", "send"]);
    const bad = checkReportSpec(spec([{ kind: "text", text: "Hi" }], { kind: "email", audience: 3 }));
    expect(bad.ok ? [] : bad.errors.join("\n")).toMatch(/kind[\s\S]*audience|audience[\s\S]*kind/);
  });
});

describe("ADR 0107: the runner", () => {
  const rows = [
    { line: "TR", status: "Delayed", planned: 10, done: 4 },
    { line: "TR", status: "In Progress", planned: 6, done: 6 },
    { line: "LV", status: "Delayed", planned: 4, done: 1 },
    { line: "MB", status: "Completed", planned: null, done: 2 },
  ];
  it("filters, groups, sums, divides, sorts and cuts", () => {
    const out = runQuery(rows, {
      source: "orders", where: [{ field: "status", op: "ne", value: "Completed" }], groupBy: ["line"],
      measures: [{ id: "n", agg: "count" }, { id: "p", agg: "sum", field: "planned" }, { id: "d", agg: "sum", field: "done" }, { id: "share", agg: "ratio", of: "d", to: "p" }],
      sort: [{ by: "share", desc: true }], limit: 1,
    }, ctx);
    expect(out).toEqual([{ line: "TR", n: 2, p: 16, d: 10, share: 10 / 16 }]);
  });
  it("a measure of no rows is one row of the whole", () => {
    expect(runQuery([], { source: "orders", measures: [{ id: "n", agg: "count" }] }, ctx)).toEqual([{ n: 0 }]);
  });
  it("a table writes each cell in its format, links it, and splits by a field", () => {
    const b: TableBlock = { kind: "table", id: "t", query: { source: "orders" }, splitBy: "line", columns: [{ field: "status", badge: { Delayed: "danger" } }, { field: "done", format: "int", link: { screen: "log", day: "{$day}", lineOf: "{line}", output: "" } }] };
    const views = blockViews(b, () => rows, ctx, "x") as TableView[];
    expect(views.map((v) => v.title)).toEqual(["Transformers", "LV Panels", "Meter Boxes"]); // a line in its format: its name
    const cell = views[0].rows[0].cells[1];
    expect(cell).toMatchObject({ t: "4", h: "/records?day=2026-12-14&lineOf=TR&output=" });
    expect(views[0].rows[0].cells[0].b).toBe("danger");
  });
  it("a pivot is rows by a field and a column per value met", () => {
    const v = tableView({ kind: "table", query: { source: "orders" }, columns: [{ field: "line", label: "Line" }], pivot: { rows: ["line"], cols: "status", value: "done", format: "int" } }, rows, ctx, "p");
    expect(v.columns.map((c) => c.label)).toEqual(["Line", "Delayed", "In Progress", "Completed"]);
    expect(v.rows[0].cells.map((c) => c.t)).toEqual(["Transformers", "4", "6", "—"]);
    const f = tableView({ kind: "table", query: { source: "orders" }, columns: [{ field: "line" }], filters: [{ field: "line", param: "lineOf" }], pivot: { rows: ["line"], cols: "status", value: "done" } }, rows, ctx, "p");
    expect(f.rows.map((r) => r.f.lineOf)).toEqual(["TR", "LV", "MB"]); // a pivot's row filters by its group
  });
  it("a Total row sums the rows given: all on the server, the rows a filter leaves on the screen", () => {
    const v = tableView({ kind: "table", query: { source: "orders" }, columns: [{ field: "line" }, { field: "done", format: "int" }], total: true, filters: [{ field: "line" }] }, rows, ctx, "t");
    expect(v.total!.map((c) => c.t)).toEqual(["Total", "13"]);
    expect(totalOf(v.total, v.columns, v.rows.filter((r) => r.f.line === "TR"))!.map((c) => c.t)).toEqual(["Total", "10"]);
  });
});

describe("ADR 0107: templates and links", () => {
  it("fills slots in their format, drops an optional part with an empty slot, and reads the filters", () => {
    expect(fill("{done|int} of {planned|int}[[ · {note}]] on {$day|day}", { done: 1234, planned: 2000, note: "" }, ctx)).toMatch(/^1,234 of 2,000 on /);
    expect(fill("[[{action} · ]]{mo}", { action: "wait for {mo}", mo: "MO-1" }, ctx)).toBe("wait for {mo} · MO-1"); // a value is never filled again
    expect(holds("{delayed}", { delayed: 0 }, ctx)).toBe(false);
    expect(holds("!{delayed}", { delayed: 0 }, ctx)).toBe(true);
  });
  it("a link stays in the app: a report drill, a row's own address only when it is the app's", () => {
    expect(hrefOf({ screen: "report", slug: "production", page: "mtr", day: "{$day}", hash: "gaps" }, {}, ctx)).toBe("/reports/production?page=mtr&day=2026-12-14#gaps");
    expect(hrefOf({ screen: "report", page: "x" }, {}, ctx)).toBe("/reports/dashboard?page=x");
    // a page only the Excel file holds: the app's own screen of that name, else no link (#1400)
    const screen = { ...ctx, pages: "daily records" };
    expect(hrefOf({ screen: "report", page: "{p}", from: "{$day}", mPart: "Tank" }, { p: "mtr" }, screen)).toBe("/orders?view=handover&step=mtr&from=2026-12-14&q=Tank");
    expect(hrefOf({ screen: "report", page: "delayed" }, {}, screen)).toBeNull();
    expect(hrefOf({ screen: "report", page: "records" }, {}, screen)).toBe("/reports/dashboard?page=records");
    expect(hrefOf({ screen: "row", field: "href" }, { href: "/reports/checks?x=1" }, ctx)).toBe("/reports/checks?x=1");
    for (const href of ["//evil.com", "/\\evil.com", "https://evil.com"]) expect(hrefOf({ screen: "row", field: "href" }, { href }, ctx)).toBeNull();
    expect(hrefOf({ screen: "report", slug: "../admin" }, {}, ctx)).toBeNull();
  });
});


describe("#823: a report's look is part of its definition (an API edit, no release)", () => {
  it("takes the Excel look, section frames and accents, tile cards, chart colours, compact tables, column widths and findings shown", () => {
    const c = checkReportSpec(spec([
      { kind: "notes", query: { source: "checks" }, text: "{what}", lead: "{source}", badge: "level", tone: "level", shown: 3 },
      { kind: "tiles", style: "cards", items: [{ label: "Made", query: { source: "lines" }, value: "madeOnDay", accent: "TR" }] },
      { kind: "chart", form: "bar", query: { source: "unitsByDay" }, x: "label", y: ["made"], each: "line", colors: ["line", "warn"] },
      { kind: "table", query: { source: "orders" }, density: "compact", columns: [{ field: "mo", width: 22 }] },
    ], { look: { excel: { font: "Arial", size: 11, brand: "0b5394", series: ["0B5394", "E69138"], lines: { MB: "674EA7" }, rowHeight: 20 } } }));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    expect(c.spec.look).toEqual({ excel: { font: "Arial", size: 11, brand: "0B5394", series: ["0B5394", "E69138"], lines: { MB: "674EA7" }, rowHeight: 20 } });
    const [notes, tiles, chart, table] = c.spec.pages[0].sections[0].blocks;
    expect(notes).toMatchObject({ lead: "{source}", badge: "level", tone: "level", shown: 3 });
    expect(tiles).toMatchObject({ style: "cards", items: [{ accent: "TR" }] });
    expect(chart).toMatchObject({ colors: ["line", "warn"] });
    expect(table).toMatchObject({ density: "compact", columns: [{ field: "mo", width: 22 }] });
    const framed = checkReportSpec({ v: 1, title: "T", filters: [{ kind: "day" }], pages: [{ id: "main", title: "Main", sections: [{ frame: true, accent: "LV", blocks: [] }] }] });
    expect(framed.ok && framed.spec.pages[0].sections[0]).toMatchObject({ frame: true, accent: "LV" });
  });

  it("refuses a colour that is not RRGGBB, a font or accent not offered, a size out of range", () => {
    const c = checkReportSpec(spec([{ kind: "tiles", items: [{ label: "x", query: { source: "lines" }, value: "madeOnDay", accent: "pink" }] }],
      { look: { excel: { brand: "url(x)", font: "Comic Sans", size: 40, extra: 1 } } }));
    const text = c.ok ? "" : c.errors.join("\n");
    expect(text).toMatch(/look\.excel\.brand: must be a colour RRGGBB/);
    expect(text).toMatch(/look\.excel\.font: must be one of/);
    expect(text).toMatch(/look\.excel\.size: must be a whole number 8–14/);
    expect(text).toMatch(/unknown key "extra"/);
    expect(text).toMatch(/accent: must be one of/);
  });

  it("a notes block gives each finding its bold lead, its level and the level's colour", () => {
    const rows = [{ level: "Blocked", source: "Papers", what: "No papers", count: 1, href: "/records" }, { level: "Needs review", source: "MTR", what: "Sync late", count: 1, href: null }];
    const [v] = blockViews({ kind: "notes", query: { source: "checks" }, text: "{what}", lead: "{source}", badge: "level", tone: "level", shown: 1 }, () => rows, ctx, "n");
    expect(v).toMatchObject({ kind: "notes", shown: 1, items: [{ t: "No papers", lead: "Papers", b: "Blocked", n: "bad" }, { t: "Sync late", lead: "MTR", b: "Needs review", n: "warn" }] });
  });

  it("the Excel look fills what the definition leaves out", () => {
    expect(excelLookOf(undefined)).toEqual(DEFAULT_EXCEL_LOOK);
    const l = excelLookOf({ excel: { brand: "0B5394", lines: { MB: "674EA7" } } });
    expect(l).toMatchObject({ brand: "0B5394", font: "Poppins", lines: { TR: DEFAULT_EXCEL_LOOK.lines.TR, MB: "674EA7" } });
    expect(accentHex(l, "line", "MB")).toBe("674EA7");
    expect(accentHex(l, "brand")).toBe("0B5394");
    expect(accentHex(l, "line")).toBe("0B5394");
  });

  it("#1103: the theme's keys are definition keys, checked; a zero is – unless the look says 0", () => {
    const base = checkReportSpec({ v: 1, title: "T", pages: [{ id: "p", title: "P", sections: [{ blocks: [{ kind: "text", text: "x" }] }] }] });
    expect(base.ok ? [] : base.errors).toEqual([]);
    const ok = checkReportSpec({ ...(base.ok ? base.spec : {}), look: { excel: { grid: "boxed", heads: "solid", zero: "zero", titleAlign: "left", bands: false, rule: "cccccc", accent: "2DC74D", card: "FFFFFF", total: "EEEEEE" } } });
    expect(ok.ok && ok.spec.look?.excel).toEqual({ grid: "boxed", heads: "solid", zero: "zero", titleAlign: "left", bands: false, rule: "CCCCCC", accent: "2DC74D", card: "FFFFFF", total: "EEEEEE" });
    const bad = checkReportSpec({ ...(base.ok ? base.spec : {}), look: { excel: { grid: "dots", rule: "red" } } });
    expect(bad.ok ? [] : bad.errors.join("\n")).toMatch(/grid.*rows, boxed[\s\S]*rule.*RRGGBB/);
    const L = excelLookOf(undefined);
    expect([zeroFormat(L, "#,##0"), zeroFormat(L, "0%"), zeroFormat(L, "+#,##0;-#,##0;0")]).toEqual(['#,##0;-#,##0;"–"', '0%;-0%;"–"', "+#,##0;-#,##0;0"]);
    expect(zeroFormat({ ...L, zero: "zero" }, "#,##0")).toBe("#,##0");
  });
});

describe("#828: tables like the Plan Tracker, trees, compare tiles, tabs and slicers, by definition", () => {
  const rows = [
    { line: "TR", mo: "A1", status: "Delayed", planned: 4, done: 1, madeOnDay: 1 },
    { line: "TR", mo: "A2", status: "In progress", planned: 2, done: 2, madeOnDay: 0 },
    { line: "LV", mo: "B1", status: "Completed", planned: 6, done: 6, madeOnDay: 3 },
  ];
  const table = (extra: Record<string, unknown>): TableBlock => {
    const c = checkReportSpec(spec([{ kind: "table", query: { source: "orders" }, columns: [{ field: "mo", group: "Order" }, { field: "status", group: "Order" }, { field: "planned", rules: [{ kind: "bar", accent: "TR" }] },
      { field: "done", rules: [{ kind: "scale" }, { kind: "icons", set: "arrows" }] }, { field: "madeOnDay", rules: [{ kind: "when", op: "eq", value: "Delayed", field: "status", accent: "bad" }] }], ...extra }]));
    expect(c.ok ? [] : c.errors).toEqual([]);
    return (c.ok ? c.spec.pages[0].sections[0].blocks[0] : null) as TableBlock;
  };

  it("marks each cell by its column's rules and keeps the grouped heads", () => {
    const v = tableView(table({}), rows, ctx, "t");
    expect(v.columns.map((c) => c.group ?? "")).toEqual(["Order", "Order", "", "", ""]);
    expect(v.rows.map((r) => r.cells[2].x?.bar)).toEqual([4 / 6, 2 / 6, 1]);
    expect(v.rows.map((r) => r.cells[3].x?.scale)).toEqual([0, 0.2, 1]);
    expect(v.rows.map((r) => r.cells[3].x?.icon)).toEqual([0, 0, 2]);
    expect(v.rows.map((r) => r.cells[4].x?.accent)).toEqual(["bad", undefined, undefined]);
  });

  it("groups rows under folding heads with their subtotals, and offers a filter per text column", () => {
    const v = tableView(table({ groupRows: { by: "line", total: true }, columnFilters: true }), rows, ctx, "t");
    expect(v.groups?.map((g) => [g.label, g.open, g.total?.[2].v])).toEqual([["Transformers", false, 6], ["LV Panels", false, 6]]);
    expect(v.rows.map((r) => r.g)).toEqual([0, 0, 1]);
    expect(v.filters.map((f) => f.param)).toEqual(["t-mo", "t-status"]);
    expect(v.autoFilter).toBe(true);
  });

  it("bands every other group when asked (#1051)", () => {
    expect(tableView(table({ groupRows: { by: "line", band: true } }), rows, ctx, "t").band).toBe(true);
    expect(tableView(table({ groupRows: { by: "line" } }), rows, ctx, "t").band).toBeUndefined();
  });

  it("gives a tile its change against the day before, coloured by the better way", () => {
    const c = checkReportSpec(spec([{ kind: "tiles", items: [{ label: "Made", query: { source: "orders", measures: [{ id: "made", agg: "sum", field: "madeOnDay" }] }, value: "made", compare: { better: "up" } }] }]));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    const b = c.spec.pages[0].sections[0].blocks[0];
    const [v] = blockViews(b, (q) => (q.offset === -1 ? rows.slice(0, 1) : rows), ctx, "x");
    expect(v.kind === "tiles" && v.items[0].d).toEqual({ t: "+3", way: 1, n: "ok", label: "vs the day before" });
  });

  it("draws a tree of nodes summed per level, tabs on blocks, and a slicer filter", () => {
    const c = checkReportSpec(spec([{ kind: "tree", tab: "Map", query: { source: "orders" }, open: 1, levels: [
      { by: "line", stats: [{ label: "planned", value: "planned" }] },
      { by: "mo", badge: "status", tone: "status", sub: "{done} of {planned}" },
    ] }], { filters: [{ kind: "day" }, { kind: "field", source: "orders", field: "status", label: "Status" }] }));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    expect(c.spec.filters[1]).toEqual({ kind: "field", source: "orders", field: "status", label: "Status" });
    const [v] = blockViews(c.spec.pages[0].sections[0].blocks[0], () => rows, ctx, "x");
    expect(v.tab).toBe("Map");
    if (v.kind !== "tree") throw new Error("a tree");
    expect(v.nodes.map((n) => [n.t, n.stats[0].t, n.open, n.kids.length])).toEqual([["Transformers", "6", true, 2], ["LV Panels", "6", true, 1]]);
    expect(v.nodes[0].kids[0]).toMatchObject({ t: "A1", b: "Delayed", n: "bad", sub: "1 of 4", open: false });
  });

  it("refuses a rule, a slicer or a tree it cannot read", () => {
    const c = checkReportSpec(spec([
      { kind: "table", query: { source: "orders" }, columns: [{ field: "mo", rules: [{ kind: "glow" }] }], groupRows: { by: "nope" } },
      { kind: "tree", query: { source: "orders" }, levels: [] },
    ], { filters: [{ kind: "field", source: "orders", field: "status", param: "day" }] }));
    const text = c.ok ? "" : c.errors.join("\n");
    expect(text).toMatch(/rules\[0\]\.kind: must be one of/);
    expect(text).toMatch(/groupRows\.by: "nope" is no field/);
    expect(text).toMatch(/levels: is required \(1 to 4 levels\)/);
    expect(text).toMatch(/"day" is a filter of the report's own/);
  });
});

describe("#832: the screens as sources, sparklines, heat maps, cross-filters, saved views and send times", () => {
  const rows = [
    { line: "TR", mo: "A1", status: "Delayed", stage: "Cutting", done: 1, madeOnDay: 1 },
    { line: "TR", mo: "A1", status: "Delayed", stage: "Welding", done: 3, madeOnDay: 2 },
    { line: "LV", mo: "B1", status: "Completed", stage: "Cutting", done: 5, madeOnDay: 3 },
  ];
  const slicer = { filters: [{ kind: "period" }, { kind: "line" }, { kind: "field", source: "orders", field: "status", label: "Status" }] };

  it("reads the Plan Tracker's grid from moStages, a heat map over a pivot's cells", () => {
    const c = checkReportSpec(spec([{ kind: "table", query: { source: "moStages" }, columns: [{ field: "mo" }], pivot: { rows: ["mo"], cols: "stage", value: "done", rules: [{ kind: "scale" }] } }]));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    const v = tableView(c.spec.pages[0].sections[0].blocks[0] as TableBlock, rows, ctx, "t");
    expect(v.columns.map((x) => [x.key, !!x.shared])).toEqual([["mo", false], ["col:Cutting", true], ["col:Welding", true]]);
    // one range over every value cell: 1 is the low, 5 the high
    expect(v.rows.map((r) => r.cells.slice(1).map((x) => x.x?.scale))).toEqual([[0, 0.5], [1, undefined]]);
  });

  it("draws a tile's last points, oldest first, ending on its own", () => {
    const c = checkReportSpec(spec([{ kind: "tiles", items: [{ label: "Made", query: { source: "orders", measures: [{ id: "made", agg: "sum", field: "madeOnDay" }] }, value: "made", spark: { points: 3 } }] }]));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    const [v] = blockViews(c.spec.pages[0].sections[0].blocks[0], (q) => (q.offset === -2 ? rows.slice(0, 1) : q.offset === -1 ? [] : rows), ctx, "x");
    expect(v.kind === "tiles" && v.items[0].sp).toEqual({ v: [1, null, 6] }); // a day that read nothing is a gap, not 0
  });

  it("sets a slicer from a tapped bar or cell and clears it on the second tap", () => {
    const c = checkReportSpec(spec([
      { kind: "chart", form: "bar", query: { source: "orders", groupBy: ["status"], measures: [{ id: "n", agg: "count" }] }, x: "status", y: ["n"], pick: "status" },
      { kind: "table", query: { source: "orders" }, columns: [{ field: "status", pick: "status" }] },
    ], slicer));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    const at = { ...ctx, slug: "production", addr: "from=2026-12-01&to=2026-12-14&status=Delayed" };
    const [chart] = blockViews(c.spec.pages[0].sections[0].blocks[0], () => rows, at, "x");
    if (chart.kind !== "chart") throw new Error("a chart");
    expect(chart.charts[0].hrefs).toEqual({ Delayed: "/reports/production?from=2026-12-01&to=2026-12-14", Completed: "/reports/production?from=2026-12-01&to=2026-12-14&status=Completed" });
    const t = tableView(c.spec.pages[0].sections[0].blocks[1] as TableBlock, rows, at, "t");
    expect(t.rows[2].cells[0].h).toBe("/reports/production?from=2026-12-01&to=2026-12-14&status=Completed");
    const bad = checkReportSpec(spec([{ kind: "table", query: { source: "orders" }, columns: [{ field: "status", pick: "nope" }] }], slicer));
    expect(bad.ok ? "" : bad.errors.join("\n")).toMatch(/pick: must be the param of one of the report's field filters \(status\)/);
  });

  it("keeps saved views and send times, and works out each send's moment and file", () => {
    const c = checkReportSpec(spec([{ kind: "text", text: "x" }], {
      ...slicer,
      presets: [{ name: "TR delayed this week", period: "thisWeek", line: "TR", picks: { status: "Delayed" } }],
      schedules: [{ every: "day", at: "07:30", to: ["whatsapp"], preset: "TR delayed this week", period: "yesterday" }, { every: "week", at: "08:00", weekday: "sat", to: ["email"] }],
    }));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    expect(presetLinks(c.spec, "production", "2026-12-15")[0].href).toBe("/reports/production?from=2026-12-12&to=2026-12-15&line=TR&status=Delayed");
    // 15-12-2026 is a Tuesday; 07:00 Riyadh = 04:00 UTC: the day's send is still to come, the last was Monday's
    const t = scheduleTimes(c.spec, c.spec.schedules![0], new Date("2026-12-15T04:00:00Z"));
    expect(t).toEqual({ lastAt: "2026-12-14T04:30:00.000Z", nextAt: "2026-12-15T04:30:00.000Z", query: "from=2026-12-13&to=2026-12-13&line=TR&status=Delayed" });
    expect(scheduleTimes(c.spec, c.spec.schedules![1], new Date("2026-12-15T04:00:00Z")).nextAt).toBe("2026-12-19T05:00:00.000Z");
    const bad = checkReportSpec(spec([{ kind: "text", text: "x" }], { presets: [{ name: "x", period: "last7", picks: { nope: "1" } }], schedules: [{ every: "week", at: "25:00", to: [] }] }));
    const text = bad.ok ? "" : bad.errors.join("\n");
    expect(text).toMatch(/presets\[0\]\.period: the report has no period filter/);
    expect(text).toMatch(/presets\[0\]\.picks\.nope: is no slicer/);
    expect(text).toMatch(/schedules\[0\]\.at: must be a Riyadh time/);
  });
});

describe("#900: the old report file's pages by definition", () => {
  it("takes a month-to-date window on a period source only", () => {
    const ok = checkReportSpec(spec([{ kind: "chart", form: "bar", query: { source: "papers", window: "month" }, x: "stage", y: ["qty"] }]));
    expect(ok.ok ? [] : ok.errors).toEqual([]);
    const bad = checkReportSpec(spec([{ kind: "table", query: { source: "orders", window: "month" }, columns: [{ field: "mo" }] }]));
    expect(bad.ok ? "" : bad.errors.join("\n")).toMatch(/not read by period/);
  });

  it("groups a pivot's columns by a field (a plan's part over its stages)", () => {
    const rows = [
      { mo: "A", partLabel: "CF · Core Frame", stageShort: "CUT", cell: 4 },
      { mo: "A", partLabel: "CF · Core Frame", stageShort: "WELD", cell: "OSP" },
      { mo: "A", partLabel: "TN · Tank", stageShort: "CUT", cell: 2 },
    ];
    const heads = ["month", "status", "sn", "soi", "urgent", "customer", "fg", "mo", "bom", "kva", "rating", "type", "pt", "secItem", "qty", "ospFins", "ospTank", "ospCore", "sfm", "ral", "crc", "remarks"];
    const c = checkReportSpec(spec([{ kind: "table", query: { source: "planLines" }, columns: [{ field: "mo" }], pivot: { rows: heads, cols: "stageShort", group: "partLabel", value: "cell", formatField: "cellFormat" } }]));
    expect(c.ok ? [] : c.errors).toEqual([]);
    const v = tableView({ kind: "table", query: { source: "planLines" }, columns: [{ field: "mo" }], pivot: { rows: ["mo"], cols: "stageShort", group: "partLabel", value: "cell" } }, rows, ctx, "t");
    expect(v.columns.map((x) => [x.label, x.group ?? ""])).toEqual([["MO", ""], ["CUT", "CF · Core Frame"], ["WELD", "CF · Core Frame"], ["CUT", "TN · Tank"]]);
    expect(v.rows[0].cells.map((x) => x.t)).toEqual(["A", "4", "OSP", "2"]);
  });

  it("writes several values of a pivot as a column group each (MO Items' today and done to date)", () => {
    const rows = [{ mo: "A", stageShort: "CUT", today: 1, done: 4 }, { mo: "A", stageShort: "WELD", today: null, done: 3 }];
    const b: TableBlock = { kind: "table", query: { source: "moStages" }, columns: [{ field: "mo" }], pivot: { rows: ["mo"], cols: "stageShort", value: "today", values: [{ field: "today", label: "Today" }, { field: "done", label: "Done to date" }] } };
    expect(checkReportSpec(spec([b])).ok).toBe(true);
    const v = tableView(b, rows, ctx, "t");
    expect(v.columns.map((x) => `${x.group ?? ""}/${x.label}`)).toEqual(["/mo", "Today/CUT", "Today/WELD", "Done to date/CUT", "Done to date/WELD"].map((x) => (x === "/mo" ? `/${v.columns[0].label}` : x)));
    expect(v.rows[0].cells.slice(1).map((x) => x.v)).toEqual([1, null, 4, 3]);
    const both = checkReportSpec(spec([{ ...b, pivot: { ...b.pivot, group: "stage" } }]));
    expect(both.ok ? "" : both.errors.join("\n")).toMatch(/values or group/);
  });

  it("takes one search block, its box the address's q", () => {
    const c = checkReportSpec(spec([{ kind: "search", title: "Search the whole file" }], { look: { excel: { font: "Poppins", bands: true } } }));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    expect(blockViews(c.spec.pages[0].sections[0].blocks[0], () => [], ctx, "s")).toEqual([{ kind: "search", title: "Search the whole file", param: "q" }]);
    expect(excelLookOf(c.spec.look)).toMatchObject({ font: "Poppins", bands: true });
  });
});

describe("#943: the screen and the Excel file apart, by definition", () => {
  const two = {
    v: 1, title: "Test", filters: [{ kind: "day" }],
    pages: [
      { id: "main", title: "Main", sections: [
        { title: "Both", blocks: [{ kind: "table", query: { source: "orders" }, columns: [{ field: "mo" }, { field: "line", show: "screen" }, { field: "status", show: "excel" }] }] },
        { title: "Screen", blocks: [{ kind: "text", text: "On screen", show: "screen", tab: "A" }] },
        { title: "File", show: "excel", blocks: [{ kind: "text", text: "In the file" }] },
      ] },
      { id: "data", title: "Data", show: "excel", sections: [{ blocks: [{ kind: "text", text: "Rows" }] }] },
    ],
  };

  it("keeps show on a page, section, block and column, and each output gets only its own", () => {
    const c = checkReportSpec(two);
    expect(c.ok ? [] : c.errors).toEqual([]);
    const s = c.ok ? c.spec : ({} as ReportSpec);
    expect(s.pages[0].sections[1].blocks[0]).toMatchObject({ show: "screen", tab: "A" });
    const screen = specFor(s, "screen"), excel = specFor(s, "excel");
    expect(screen.pages.map((p) => p.id)).toEqual(["main"]);
    expect(screen.pages[0].sections.map((x) => x.title)).toEqual(["Both", "Screen"]);
    expect((screen.pages[0].sections[0].blocks[0] as TableBlock).columns.map((x) => x.field)).toEqual(["mo", "line"]);
    expect(excel.pages.map((p) => p.id)).toEqual(["main", "data"]);
    expect(excel.pages[0].sections.map((x) => x.title)).toEqual(["Both", "File"]);
    expect((excel.pages[0].sections[0].blocks[0] as TableBlock).columns.map((x) => x.field)).toEqual(["mo", "status"]);
    // a page marked screenLast stands last on the screen alone, which opens on its first page (#1254)
    const pageOf = (id: string, x = {}) => ({ id, title: id, sections: [{ blocks: [{ kind: "text", text: "x" }] }], ...x });
    const lastOne = checkReportSpec({ v: 1, title: "T", filters: [], pages: [pageOf("search", { screenLast: true }), pageOf("daily")] });
    expect(lastOne.ok && [specFor(lastOne.spec, "screen"), specFor(lastOne.spec, "excel")].map((x) => x.pages.map((p) => p.id))).toEqual([["daily", "search"], ["search", "daily"]]);
    // a pivot's column after its own that shows on the screen alone is in no file (#1395)
    const wide = { pages: [{ id: "p", title: "P", sections: [{ blocks: [{ kind: "table" as const, query: { source: "departments" as const }, columns: [{ field: "dept" }, { field: "target" }, { field: "needs", show: "screen" as const }], pivot: { rows: ["dept"], cols: "label", value: "shown", after: ["target", "needs"] } }] }] }] };
    const afterOf = (out: "screen" | "excel") => (specFor(wide, out).pages[0].sections[0].blocks[0] as { pivot: { after: string[] } }).pivot.after;
    expect([afterOf("screen"), afterOf("excel")]).toEqual([["target", "needs"], ["target"]]);
    const onlyScreen = specFor({ pages: [{ id: "p", title: "P", sections: [{ blocks: [{ kind: "table", query: { source: "orders" }, columns: [{ field: "mo", show: "screen" }] }, { kind: "text", text: "x" }] }] }] } as ReportSpec, "excel");
    expect(onlyScreen.pages[0].sections[0].blocks.map((b) => b.kind)).toEqual(["text"]);
  });

  it("refuses a wrong output and a report one output would show nothing of", () => {
    const bad = checkReportSpec({ ...two, pages: [{ ...two.pages[1], show: "pdf" }] });
    expect(bad.ok ? [] : bad.errors.join("\n")).toMatch(/pages\[0\]\.show: must be one of screen, excel/);
    const none = checkReportSpec({ ...two, pages: [two.pages[1]] });
    expect(none.ok ? [] : none.errors).toContain("pages: none shows in the screen");
  });
});

describe("#948: the Excel file's own sheets, print, protection, variants and name, by definition", () => {
  const def = {
    v: 1, title: "Test", filters: [{ kind: "period" }],
    excelNav: { index: "Index", period: true, protect: { edit: ["data", "period"] }, print: { paper: "A3", footer: "{title} | Page {page} of {pages}" }, fileName: "Production_report_{to}", dateFormat: "dd-mm-yyyy" },
    variants: [{ id: "mgmt", name: "Management summary", pages: ["main"] }, { id: "full", name: "Detailed", pages: ["main", "data"] }],
    pages: [
      { id: "main", title: "Main", sheet: { name: "Summary", order: 2, color: "1A8150", freeze: { rows: 3, cols: 1 }, print: { orientation: "portrait", fitWide: 1, fitTall: 0 } }, sections: [{ blocks: [{ kind: "text", text: "x" }] }] },
      { id: "data", title: "Data rows", sheet: { into: "main" }, sections: [{ blocks: [{ kind: "text", text: "y" }] }] },
    ],
    schedules: [{ every: "day", at: "07:30", to: ["whatsapp"], variant: "mgmt" }],
  };

  it("keeps the file's keys and refuses what Excel or the report cannot take", () => {
    const c = checkReportSpec(def);
    expect(c.ok ? [] : c.errors).toEqual([]);
    const s = c.ok ? c.spec : ({} as ReportSpec);
    expect(s.excelNav).toEqual(def.excelNav);
    expect(s.pages[0].sheet).toEqual(def.pages[0].sheet);
    expect(s.variants).toEqual(def.variants);
    expect(s.schedules?.[0].variant).toBe("mgmt");
    const bad = checkReportSpec({
      ...def,
      excelNav: { index: "a/b", protect: { edit: ["all"] }, fileName: "x_{week}", print: { paper: "A5", header: "{time}" } },
      variants: [{ id: "x", name: "X", pages: ["nope"] }],
      pages: [{ ...def.pages[0], sheet: { into: "main", color: "red", freeze: { rows: 99 } } }, { ...def.pages[1], sheet: { into: "ghost" } }],
      schedules: [{ every: "day", at: "07:30", to: ["email"], variant: "y" }],
    });
    const text = bad.ok ? "" : bad.errors.join("\n");
    for (const w of ["excelNav.index", "excelNav.protect.edit[0]", "excelNav.fileName", "excelNav.print.paper", "excelNav.print.header", "variants[0].pages[0]",
      "pages[0].sheet.color", "pages[0].sheet.freeze.rows", "pages[0].sheet.into", "pages[1].sheet.into", "schedules[0].variant"]) expect(text).toContain(w);
  });

  it("cuts a variant's pages and names the file by its pattern", () => {
    const c = checkReportSpec(def), s = c.ok ? c.spec : ({} as ReportSpec);
    expect(variantOf(s, "mgmt")?.pages.map((p) => p.id)).toEqual(["main"]);
    expect(variantOf(s, undefined)?.pages.length).toBe(2);
    expect(variantOf(s, "other")).toBeNull();
    expect(fileNameOf(s.excelNav, { title: "Production report", day: "2026-12-15", from: "2026-12-01", to: "2026-12-15" })).toBe("Production_report_15-12-2026.xlsx");
    expect(fileNameOf(undefined, { title: "Production report", day: "2026-12-15", from: "2026-12-15", to: "2026-12-15" })).toBe("Production-report_2026-12-15.xlsx");
    expect(fileNameOf(undefined, { title: "Production report", day: "2026-12-15", from: "2026-12-01", to: "2026-12-15", variant: "mgmt" })).toBe("Production-report_mgmt_2026-12-01_2026-12-15.xlsx");
  });
});

describe("#999 drawing keys", () => {
  it("takes a drawing, a column's xl, a top rule, a pivot's spark and a chart's xl; refuses a shape off its block or a page that is none", () => {
    const ok = checkReportSpec(spec([
      { kind: "drawing", query: { source: "lines" }, rows: 4, items: [{ shape: "roundRect", at: { col: 0, row: 0, cols: 3, rows: 3 }, text: "{lineName}", fill: "#1F7A4D", go: "main" }] },
      { kind: "table", query: { source: "lines" }, columns: [{ field: "lineName", xl: { fill: "warn", bold: true, border: "thin" } }, { field: "madeOnDay", rules: [{ kind: "top", n: 3, accent: "ok" }] }], pivot: { rows: ["line"], cols: "lineName", value: "madeOnDay", spark: { kind: "column" } } },
    ]));
    expect(ok.ok ? [] : ok.errors).toEqual([]);
    const bad = checkReportSpec(spec([{ kind: "drawing", rows: 2, items: [{ shape: "cloud", at: { col: 0, row: 1, cols: 2, rows: 2 } }, { shape: "rect", at: { col: 0, row: 0, cols: 1, rows: 1 }, go: "nowhere", fill: "pink" }] }]));
    const text = bad.ok ? "" : bad.errors.join("\n");
    expect(text).toMatch(/items\[0\]\.shape/);
    expect(text).toMatch(/items\[1\]\.fill/);
    expect(text).toMatch(/items\[1\]\.go/);
  });
  it("leaves a drawing out of the screen's definition", () => {
    const c = checkReportSpec(spec([{ kind: "drawing", rows: 2, items: [{ shape: "rect", at: { col: 0, row: 0, cols: 1, rows: 1 } }] }, { kind: "text", text: "x" }]));
    if (!c.ok) throw new Error(c.errors.join("\n"));
    expect(specFor(c.spec, "screen").pages[0].sections[0].blocks.map((b) => b.kind)).toEqual(["text"]);
  });
});

describe("#1083: a pivot's values nested under each column value", () => {
  it("puts each column value's values side by side, each in its own format", () => {
    const b = { kind: "table", query: { source: "delayedBoms" }, columns: [{ field: "bom" }],
      pivot: { rows: ["bom"], cols: "comp", value: "due", values: [{ field: "due", label: "Due" }, { field: "left", label: "QTY" }], nest: true } } as unknown as TableBlock;
    const v = tableView(b, [{ bom: "12011", comp: "TN", due: "2026-12-01", left: 2 }, { bom: "12011", comp: "TC", due: null, left: null }], ctx, "t");
    expect(v.columns.slice(1).map((c) => [c.group, c.label, c.format])).toEqual([["TN", "Due", "day"], ["TN", "QTY", "int"], ["TC", "Due", "day"], ["TC", "QTY", "int"]]);
  });
  it("gives each value its own look: rules over its own column, a badge, its Excel width; an empty value stays empty (#1097)", () => {
    const b = { kind: "table", query: { source: "delayedBoms" }, columns: [{ field: "bom" }],
      pivot: { rows: ["bom"], cols: "comp", value: "daysLate", nest: true, values: [
        { field: "daysLate", label: "Late (days)", width: 8, rules: [{ kind: "when", op: "gte", value: 7, accent: "bad" }] },
        { field: "waitingAt", label: "Waiting on", badge: { Cutting: "warning" } }] } } as unknown as TableBlock;
    const v = tableView(b, [{ bom: "1", comp: "TN", daysLate: 9, waitingAt: "Cutting" }, { bom: "1", comp: "TC", daysLate: 2, waitingAt: "Painting" }, { bom: "1", comp: "CB", daysLate: null, waitingAt: null }], ctx, "t");
    const [, tnLate, tnWait, tcLate, tcWait, cbLate] = v.rows[0].cells;
    expect([tnLate.x?.accent, tcLate.x?.accent, tnWait.b, tcWait.b]).toEqual(["bad", undefined, "warning", "neutral"]);
    expect(cbLate.t).toBe("");
    expect(v.columns[1]).toMatchObject({ width: 8, rules: [{ kind: "when" }] });
    expect(v.columns[1].shared).toBeUndefined();
  });
});

describe("#1094: a pivot's row total", () => {
  it("adds a Total column after the values, a sum over the row's number cells", () => {
    const b = { kind: "table", query: { source: "machineLog" }, columns: [{ field: "machine" }],
      pivot: { rows: ["machine"], cols: "item", value: "total", rowTotal: "Total" } } as unknown as TableBlock;
    const v = tableView(b, [{ machine: "Bodor", item: "Tank", total: 4 }, { machine: "Bodor", item: "Core", total: 6 }, { machine: "Punch", item: "Tank", total: 2 }], ctx, "t");
    expect(v.columns.map((c) => c.label)).toEqual(["Machine", "Tank", "Core", "Total"]);
    expect(v.rows.map((r) => r.cells.at(-1)?.v)).toEqual([10, 2]);
    expect(v.columns.at(-1)?.calc).toEqual({ op: "sum", of: ["col:Tank", "col:Core"] });
  });
});

describe("#1440: a pivot's fields shown before its value columns", () => {
  const block = { kind: "table" as const, query: { source: "planLines" as const }, columns: [{ field: "mo" }, { field: "planned", label: "Qty" }, { field: "achievement" }, { field: "done" }],
    pivot: { rows: ["mo"], cols: "stageShort", group: "partLabel", value: "cell", before: ["planned", "achievement"], after: ["done"], spark: {} } };
  const rows = [{ mo: "M1", partLabel: "Tank", stageShort: "Cut", cell: 3, planned: 10, achievement: 0.3, done: 3 }, { mo: "M1", partLabel: "Tank", stageShort: "Weld", cell: 1, planned: 10, achievement: 0.3, done: 3 }, { mo: "M2", partLabel: "Tank", stageShort: "Weld", cell: 5, planned: 5, achievement: 1, done: 5 }];
  it("puts them after the row fields, each value still under its own column, the trend over the values alone", () => {
    const c = checkReportSpec(spec([block]));
    if (!c.ok) throw new Error(c.errors.join(" "));
    const v = tableView(c.spec.pages[0].sections[0].blocks[0] as TableBlock, rows, ctx, "t");
    expect(v.columns.map((x) => x.key)).toEqual(["mo", "planned", "achievement", "col:Tank · Cut", "col:Tank · Weld", "done"]);
    expect(v.columns[1].label).toBe("Qty");
    expect(v.rows.map((r) => r.cells.map((x) => x.v))).toEqual([["M1", 10, 0.3, 3, 1, 3], ["M2", 5, 1, null, 5, 5]]);
    expect(v.spark).toMatchObject({ from: 3, to: 4 });
  });
  it("colours the value cells, not the ones before them", () => {
    const b = { ...block, pivot: { ...block.pivot, rules: [{ kind: "when", op: "gte", value: 3, accent: "ok" }] } } as unknown as TableBlock;
    expect(tableView(b, rows, ctx, "t").rows.map((r) => r.cells.map((x) => x.x?.accent))).toEqual([[undefined, undefined, undefined, "ok", undefined, undefined], [undefined, undefined, undefined, undefined, "ok", undefined]]);
  });
  it("leaves one out where its column does not show, and refuses a field named twice", () => {
    const hid = { pages: [{ id: "p", title: "P", sections: [{ blocks: [{ ...block, columns: [{ field: "mo" }, { field: "planned", show: "screen" as const }, { field: "achievement" }] }] }] }] };
    expect((specFor(hid, "excel").pages[0].sections[0].blocks[0] as { pivot: { before: string[] } }).pivot.before).toEqual(["achievement"]);
    const twice = checkReportSpec(spec([{ ...block, pivot: { ...block.pivot, before: ["done"] } }]));
    expect(!twice.ok && twice.errors.join(" ")).toContain("done stands in the table already");
    const same = checkReportSpec(spec([{ ...block, pivot: { ...block.pivot, before: ["planned", "planned"] } }]));
    expect(!same.ok && same.errors.join(" ")).toContain("planned stands in the table already");
  });
});

describe("#1440: a sheet of the file with its tab hidden", () => {
  it("is kept, and refused when no sheet would show", () => {
    const page = (id: string, hidden?: boolean) => ({ id, title: id, ...(hidden ? { sheet: { hidden: true } } : {}), sections: [{ blocks: [{ kind: "table", query: { source: "papers" }, columns: [{ field: "day" }] }] }] });
    const ok = checkReportSpec({ ...spec([]), pages: [page("a"), page("b", true)] });
    expect(ok.ok && ok.spec.pages[1].sheet).toEqual({ hidden: true });
    const no = checkReportSpec({ ...spec([]), pages: [page("a", true), page("b", true)] });
    expect(!no.ok && no.errors.join(" ")).toContain("one at least shows");
    const guest = checkReportSpec({ ...spec([]), pages: [page("a"), { ...page("b"), sheet: { into: "a", hidden: true } }] });
    expect(!guest.ok && guest.errors.join(" ")).toContain("hide that page's sheet");
  });
});

describe("pageFilters (Beda 16-12: only the filters a page uses)", () => {
  it("keeps the day, and a shift, plan month, line or slicer only where a source of the page reads it", () => {
    const filters = [{ kind: "day" as const }, { kind: "shift" as const }, { kind: "planMonth" as const }, { kind: "line" as const },
      { kind: "field" as const, source: "machineLog", field: "machine", param: "mc" }];
    const page = (source: string) => ({ sections: [{ blocks: [{ kind: "table" as const, query: { source }, columns: [{ field: "line" }] }] }] });
    expect(pageFilters(filters, page("machineLog")).map((f) => f.kind)).toEqual(["day", "shift", "line", "field"]);
    expect(pageFilters(filters, page("planLines")).map((f) => f.kind)).toEqual(["day", "shift", "planMonth", "line"]);
    expect(pageFilters(filters, { sections: [] }).map((f) => f.kind)).toEqual(["day"]);
  });
});

describe("#1212 a period report's file: a Shift cell beside its Day cell, opening on the newest day", () => {
  it("takes excelNav.shift with a period and a shift filter, and the period default newest", () => {
    const blocks = [{ kind: "table", query: { source: "departments" }, columns: [{ field: "dept" }] }];
    const ok = checkReportSpec(spec(blocks, { filters: [{ kind: "period", default: "newest" }, { kind: "shift" }], excelNav: { shift: true } }));
    expect(ok.ok).toBe(true);
    const no = checkReportSpec(spec(blocks, { filters: [{ kind: "period" }], excelNav: { shift: true } }));
    expect(!no.ok && no.errors.join(" ")).toContain("a Shift cell needs a shift filter");
  });
});

describe("#1220: a chart's own average line", () => {
  it("each small chart gets the mean a category of its stacked values; avg goes alone", () => {
    const c = checkReportSpec(spec([{ kind: "chart", form: "bar", query: { source: "papers" }, x: "day", y: ["qty"], series: "shift", each: "machine", stacked: true, targets: [{ avg: true, label: "Average a day" }] }]));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    const chart = c.spec.pages[0].sections[0].blocks[0];
    const rows = [
      { machine: "GF", day: "2026-12-01", shift: "Day", qty: 10 }, { machine: "GF", day: "2026-12-01", shift: "Night", qty: 20 },
      { machine: "GF", day: "2026-12-02", shift: "Day", qty: 15 }, { machine: "B5-19", day: "2026-12-01", shift: "Day", qty: 7 },
    ];
    const [v] = blockViews(chart, () => rows, ctx, "c") as unknown as { charts: { title: string; input: string }[] }[];
    expect(v.charts.map((ch) => [ch.title, JSON.parse(ch.input).targets])).toEqual([
      ["GF", [{ value: 22.5, label: "Average a day" }]], ["B5-19", [{ value: 7, label: "Average a day" }]],
    ]);
    const bad = checkReportSpec(spec([{ kind: "chart", form: "bar", query: { source: "papers" }, x: "day", y: ["qty"], targets: [{ avg: true, value: 3, label: "x" }] }]));
    expect(bad.ok ? "" : bad.errors.join("\n")).toMatch(/avg must be true, without value or field/);
  });
});

describe("#1220: a measure's own format", () => {
  it("a ratio may show as a number a day, a wrong format is refused", () => {
    const q = { source: "papers", groupBy: ["machine"], measures: [{ id: "pcs", agg: "sum", field: "qty" }, { id: "days", agg: "distinct", field: "day" }, { id: "perDay", agg: "ratio", of: "pcs", to: "days", format: "int" }] };
    const c = checkReportSpec(spec([{ kind: "table", query: q, columns: [{ field: "machine" }, { field: "perDay" }] }]));
    expect(c.ok ? [] : c.errors).toEqual([]);
    if (!c.ok) return;
    const [v] = blockViews(c.spec.pages[0].sections[0].blocks[0], () => [{ machine: "GF", day: "2026-12-01", qty: 10 }, { machine: "GF", day: "2026-12-02", qty: 15 }], ctx, "t") as TableView[];
    expect(v.rows[0].cells.map((x) => x.t)).toEqual(["GF", "13"]);
    const bad = checkReportSpec(spec([{ kind: "table", query: { ...q, measures: [{ id: "n", agg: "count", format: "kg" }] }, columns: [{ field: "n" }] }]));
    expect(bad.ok ? "" : bad.errors.join("\n")).toMatch(/format/);
  });
});
