import { describe, expect, it } from "vitest";
import { checkReportSpec } from "./check";
import { specFor } from "./output";
import { blockViews, tableView, type TableView } from "./run";
import type { Block, TableBlock } from "./spec";

// #1343: what the screen draws over a report's figures. The figures and the Excel file stay as they were.

const ctx = { day: "2026-12-14", from: "2026-12-14", to: "2026-12-14", shift: "full", shiftLabel: "", month: "", trackerMonth: "", today: "2026-12-15", line: "", slug: "production", page: "daily" };
const spec = (sections: unknown[]) => ({ v: 1, title: "Test", filters: [{ kind: "day" }], pages: [{ id: "daily", title: "Daily", sections }] });
const dept = { line: "TR", lineName: "Transformers", dept: "Welding", stage: "Welding", label: "Tank", component: "Tank", shownFormat: "int", target: 20, achieved: 0.5 };
const DEPTS = [
  { ...dept, shown: 10, units: 10, counted: 10 },
  { ...dept, label: "Fins", component: "Fins", shown: "25 units + 4 pcs", units: 25, counted: 25, shownFormat: "text" },
  { ...dept, label: "Mono Box", component: "Mono Box", shown: null, units: null, counted: null },
];
const table = { kind: "table", id: "dept-tr", query: { source: "departments" }, columns: [{ field: "dept" }, { field: "target" }, { field: "achieved", tone: "pct" }], pivot: { rows: ["dept"], cols: "label", value: "shown", after: ["target", "achieved"], formatField: "shownFormat" } } as unknown as TableBlock;
const PEOPLE = [{ area: "TR", dept: "Welding TX", total: 8, present: 5, absent: 2, vacation: 1 }];
const people = { kind: "table", id: "att", query: { source: "deptAttendance" }, total: true, columns: [
  { field: "dept" }, { field: "present", label: "Who came", show: "screen", dots: [{ field: "present", accent: "ok" }, { field: "absent", accent: "bad" }] }, { field: "present" },
  { field: "overtime", rules: [{ kind: "bar", accent: "brand", show: "screen" }] }] };

describe("#1343: a report's figures drawn on the screen", () => {
  it("a department's figure says how far it came of its target, and by what key its other days are read", () => {
    const cells = tableView(table, DEPTS, ctx, "0").rows[0].cells, by = (t: string) => cells.find((c) => c.t === t)!;
    expect(by("10").x?.reach).toBe(0.5);
    expect(by("25 units + 4 pcs").x?.reach).toBe(1);
    expect(by("10").k).toBe("TR|Welding|Tank");
    expect(by("50%").k).toBe("TR|Welding");
    expect(cells.filter((c) => c.x?.reach !== undefined)).toHaveLength(2);
  });

  it("a traced run, the Excel file's, carries none of it", () => {
    const rows = tableView(table, DEPTS, ctx, "0", true as never).rows;
    expect(JSON.stringify(rows)).not.toMatch(/"reach"|"k":/);
  });

  it("dots count the people, stand under a name of their own and add nothing to the total", () => {
    const c = checkReportSpec(spec([{ blocks: [people] }]));
    expect(c.ok ? [] : c.errors).toEqual([]);
    const v = blockViews(people as unknown as Block, () => PEOPLE, ctx, "0")[0] as TableView;
    expect(v.rows[0].cells[1].x?.dots?.map((d) => d.n)).toEqual([5, 2]);
    expect(new Set(v.columns.map((x) => x.key)).size).toBe(v.columns.length);
    expect(v.total?.[1]?.v ?? null).toBeNull();
    expect(v.total?.[2]?.v).toBe(5);
  });

  it("the Excel file's definition is the one it was: no dots, no bar of the screen's", () => {
    const plain = { ...people, columns: [{ field: "dept" }, { field: "present" }, { field: "overtime" }] };
    const meters = { title: "How far", show: "screen", blocks: [{ kind: "meters", each: "lineName", query: { source: "departments", groupBy: ["line", "lineName", "dept"], measures: [{ id: "achieved", agg: "first", field: "achieved" }] }, label: "{dept}", value: "achieved", tone: "pct" }] };
    const a = checkReportSpec(spec([meters, { blocks: [people] }])), b = checkReportSpec(spec([{ blocks: [plain] }]));
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(specFor(a.spec, "excel")).toEqual(specFor(b.spec, "excel"));
  });

  it("a column says what its words are drawn as, and only a drawing there is (#1373)", () => {
    const drawn = (sign: string) => ({ ...people, columns: [{ field: "area", sign }, { field: "present" }] });
    const c = checkReportSpec(spec([{ blocks: [drawn("line")] }]));
    expect(c.ok).toBe(true);
    expect((blockViews(drawn("line") as unknown as Block, () => PEOPLE, ctx, "0")[0] as TableView).columns.map((x) => x.sign)).toEqual(["line", undefined]);
    expect(checkReportSpec(spec([{ blocks: [drawn("star")] }])).ok).toBe(false);
  });

  it("a key it does not know is refused", () => {
    const c = checkReportSpec(spec([{ blocks: [{ ...people, columns: [{ field: "dept" }, { field: "present", dots: [{ field: "salary", accent: "ok" }] }] }] }]));
    expect(c.ok).toBe(false);
  });
});
