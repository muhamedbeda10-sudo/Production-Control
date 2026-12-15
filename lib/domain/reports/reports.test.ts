import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { checkReportSpec, checkSlug } from "./check";
import { delayedMosHref, hrefOf } from "./links";
import { blockViews, runQuery, tableView, type TableView } from "./run";
import { fill, holds } from "./template";
import { totalOf } from "./total";
import { DEFAULT_EXCEL_LOOK, accentHex, excelLookOf } from "./look";
import type { TableBlock } from "./spec";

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
    expect(checkSlug("daily")).toMatch(/old report file/); // the old production file keeps its word until #806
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
    expect(cell).toMatchObject({ t: "4", h: "/log?day=2026-12-14&lineOf=TR&output=" });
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
  it("#819: a day's delayed MOs open on the Production report's Delayed MOs page", () => {
    expect(delayedMosHref("2026-12-08")).toBe("/reports/production?day=2026-12-08&page=delayed#delayed-mos");
    expect(delayedMosHref(null)).toBe("/reports/production?page=delayed#delayed-mos");
  });
  it("fills slots in their format, drops an optional part with an empty slot, and reads the filters", () => {
    expect(fill("{done|int} of {planned|int}[[ · {note}]] on {$day|day}", { done: 1234, planned: 2000, note: "" }, ctx)).toMatch(/^1,234 of 2,000 on /);
    expect(fill("[[{action} · ]]{mo}", { action: "wait for {mo}", mo: "MO-1" }, ctx)).toBe("wait for {mo} · MO-1"); // a value is never filled again
    expect(holds("{delayed}", { delayed: 0 }, ctx)).toBe(false);
    expect(holds("!{delayed}", { delayed: 0 }, ctx)).toBe(true);
  });
  it("a link stays in the app: a report drill, a row's own address only when it is the app's", () => {
    expect(hrefOf({ screen: "report", slug: "production", page: "mtr", day: "{$day}", hash: "gaps" }, {}, ctx)).toBe("/reports/production?page=mtr&day=2026-12-14#gaps");
    expect(hrefOf({ screen: "report", page: "x" }, {}, ctx)).toBe("/reports/dashboard?page=x");
    expect(hrefOf({ screen: "row", field: "href" }, { href: "/log/quality?x=1" }, ctx)).toBe("/log/quality?x=1");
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
    const rows = [{ level: "Blocked", source: "Papers", what: "No papers", count: 1, href: "/log" }, { level: "Needs review", source: "MTR", what: "Sync late", count: 1, href: null }];
    const [v] = blockViews({ kind: "notes", query: { source: "checks" }, text: "{what}", lead: "{source}", badge: "level", tone: "level", shown: 1 }, () => rows, ctx, "n");
    expect(v).toMatchObject({ kind: "notes", shown: 1, items: [{ t: "No papers", lead: "Papers", b: "Blocked", n: "bad" }, { t: "Sync late", lead: "MTR", b: "Needs review", n: "warn" }] });
  });

  it("the Excel look fills what the definition leaves out", () => {
    expect(excelLookOf(undefined)).toEqual(DEFAULT_EXCEL_LOOK);
    const l = excelLookOf({ excel: { brand: "0B5394", lines: { MB: "674EA7" } } });
    expect(l).toMatchObject({ brand: "0B5394", font: "Calibri", lines: { TR: DEFAULT_EXCEL_LOOK.lines.TR, MB: "674EA7" } });
    expect(accentHex(l, "line", "MB")).toBe("674EA7");
    expect(accentHex(l, "brand")).toBe("0B5394");
    expect(accentHex(l, "line")).toBe("0B5394");
  });
});
