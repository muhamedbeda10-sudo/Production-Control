import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "@/lib/tracking/engine";
import { lvTrackerRows, planStepsOf, trTrackerRows } from "@/lib/tracking/oldTracker";
import { PRODUCT_LINES, type ProductLine } from "./lines";
import { rowsOfLine } from "./lv";
import { isPlanHeading, orderBoardOf, type BoardCell, type BoardRow } from "./orderBoard";
import { gridMonth, gridMonths, gridSays, planGridOf, stateSays, waitsSays, idleSays, type PlanSteps } from "./planGrid";

const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const out = ENG.computeAll({ ...inp, rd: ENG.logDays(inp)[0], shift: "Shift: Day + Night" }), steps = planStepsOf(out), tr = trTrackerRows(out), lv = lvTrackerRows(out);
const boardOf = (line: ProductLine) => orderBoardOf(line, "2026-12-08", { tr, lv: line === "TR" ? [] : rowsOfLine(lv, line).filter((r) => !isPlanHeading(r)) }, {});

const cell = (need: number, segs: [string, number][], more: Partial<BoardCell> = {}): BoardCell => ({ need, outside: 0, done: segs.at(-1)![1], segments: segs.map(([stage, done]) => ({ stage, done })), holds: null, ...more });
const row = (mo: string, required: number, made: number, cells: Record<string, BoardCell>, more: Partial<BoardRow> = {}): BoardRow => ({
  mo, bom: "B1", customer: "", soi: "", kva: "500", months: ["January 2027"], planWeek: null, required, made, left: required - made, progress: null, status: "", delivery: "", due: null, daysLate: null,
  reason: "", recovery: "", facts: [], late: false, urgent: false, priority: false, noMap: false, held: "Cut", heldPart: "", cells, ...more,
});
const COLS = [{ key: "TN", label: "Tank" }, { key: "CB", label: "Cable box" }];
const grid = (rows: BoardRow[], plans: Record<string, PlanSteps> = {}, line: ProductLine = "TR", month = "January 2027") => planGridOf({ line, columns: COLS, rows }, month, new Map(Object.entries(plans)));

describe("a month plan as a grid (#1459)", () => {
  it.each(PRODUCT_LINES)("%s: each plan's totals are its orders' own, a BoM's row its orders' together, and no cell passes what it needs", (line) => {
    const board = boardOf(line), months = gridMonths(board.rows);
    expect(months.length).toBeGreaterThan(0);
    for (const month of months) {
      const g = planGridOf(board, month, steps), mine = board.rows.filter((r) => r.required > 0 && r.months[0] === month);
      const orders = g.rows.flatMap((r) => (r.orders.length ? r.orders : [r]));
      expect(orders).toHaveLength(mine.length);
      expect([g.required, g.made]).toEqual([mine.reduce((n, r) => n + r.required, 0), mine.reduce((n, r) => n + r.made, 0)]);
      for (const k of ["required", "made", "left"] as const) expect(g.rows.reduce((n, r) => n + r[k], 0)).toBe(g[k]);
      expect(new Set(g.rows.map((r) => r.key)).size).toBe(g.rows.length);
      for (const r of g.rows) for (const s of g.steps) {
        const c = r.cells[s.id];
        if (c) { expect(c.done).toBeLessThanOrEqual(c.need); expect(c.need).toBeLessThanOrEqual(r.required); expect(Number.isInteger(c.done)).toBe(true); }
        if (r.orders.length) expect(c?.done ?? 0).toBe(r.orders.reduce((n, o) => n + (o.cells[s.id]?.done ?? 0), 0));
      }
      // nothing is finished past the least finished of what it is made of
      for (const o of orders) if (o.state !== "done") for (const s of g.steps) if (s.stage === "Painting" && o.cells[s.id]) expect(o.made).toBeLessThanOrEqual(o.cells[s.id].done);
    }
  });

  it("leaves out the stages the plan does not ask for: a pressed box has no bending, a glass holder is cut and painted", () => {
    const g = planGridOf(boardOf("MB"), "December 2026", steps), of = (part: string) => g.steps.filter((s) => s.part === part).map((s) => s.head);
    expect(of("BOX")).toEqual(["Cut", "Press", "Weld", "Paint"]);
    expect(of("GLS")).toEqual(["Cut", "Paint"]);
    expect(of("INS")).toEqual(["Cut", "Bend", "Paint"]);
    expect(planGridOf(boardOf("TR"), "December 2026", steps).steps.filter((s) => s.part === "CF").map((s) => s.head)).toEqual(["Cut", "Weld", "Blast", "Sent"]);
  });

  it("counts a part taken several times a unit in whole units, never rounded up", () => {
    const g = grid([row("M1", 10, 0, { TN: cell(30, [["Punching", 29], ["Painting", 3]]) })], {}, "MB");
    expect(g.rows[0].cells).toEqual({ "TN:Punching": { need: 10, done: 9 }, "TN:Painting": { need: 10, done: 1 } });
  });

  it("marks the step an order waits at, and on a BoM the one most of its units wait at", () => {
    const at = (mo: string, left: number, part: "TN" | "CB") => row(mo, left, 0, { TN: cell(left, [["Cut", 0]], part === "TN" ? { holds: "Cut" } : {}), CB: cell(left, [["Cut", 0], ["Welding", 0]], part === "CB" ? { holds: "Welding" } : {}) });
    const g = grid([at("M1", 2, "TN"), at("M2", 5, "CB"), at("M3", 2, "TN")]);
    expect(g.rows[0].waits).toBe("CB:Welding");
    expect(waitsSays(g.rows[0], g.steps)).toBe("Cable box, weld");
    expect(g.rows[0].orders.find((o) => o.mo === "M1")!.waits).toBe("TN:Cut");
  });

  it("says what of a BoM is not cut yet beside where its begun orders wait, and on a late order nobody began", () => {
    const tn = { TN: cell(4, [["Cut", 0]]) }, of = (...rows: BoardRow[]) => idleSays(grid(rows).rows[0]);
    expect(of(row("M1", 4, 0, tn), row("M2", 9, 0, tn, { held: "idle" }))).toBe("9 not cut yet");
    expect(of(row("M1", 4, 0, tn, { held: "idle", late: true, daysLate: 2 }))).toBe("Not cut yet");
    expect(of(row("M1", 4, 0, tn, { held: "idle" }))).toBe("");
    expect(of(row("M1", 4, 0, tn))).toBe("");
  });

  it("says a BoM by the worst of its orders: late, in work once one is begun, finished when all are", () => {
    const tn = { TN: cell(4, [["Cut", 0]]) }, state = (...rows: BoardRow[]) => stateSays(grid(rows).rows[0]);
    expect(state(row("M1", 4, 0, tn, { held: "idle" }), row("M2", 4, 0, tn, { held: "idle" }))).toBe("Not cut yet");
    expect(state(row("M1", 4, 0, tn, { held: "idle" }), row("M2", 4, 4, tn, { held: "made" }))).toBe("In work");
    expect(state(row("M1", 4, 0, tn, { held: "idle", late: true, daysLate: 1 }), row("M2", 4, 0, tn))).toBe("1 day late");
    expect(state(row("M1", 4, 4, tn, { held: "closed" }), row("M2", 4, 4, tn, { held: "made" }))).toBe("Finished");
  });

  it("says what is bought outside, and leaves a cancelled order and another month out", () => {
    const g = grid([row("M1", 4, 0, { TN: cell(0, [["Cut", 0]], { outside: 4 }), CB: cell(4, [["Cut", 1]]) }), row("M2", 0, 0, {}), row("M3", 9, 0, {}, { months: ["December 2026"] })], { "M1|January 2027": { parts: {}, fins: "outside" } });
    expect(g.orders).toBe(1);
    expect(g.rows[0]).toMatchObject({ mo: "M1", outside: ["TN"], fins: "outside", type: "500 kVA" });
    expect(gridSays(g)).toBe("January 2027: 0 of 4 transformers finished, 4 left");
  });

  it("opens on the month asked, the day's own, else the newest with units left", () => {
    const rows = [row("A", 1, 1, {}, { months: ["December 2026"] }), row("B", 2, 0, {}, { months: ["November 2026"] })];
    expect(gridMonths(rows)).toEqual(["December 2026", "November 2026"]);
    expect([gridMonth(rows, "December 2026", "January 2027"), gridMonth(rows, "", "December 2026"), gridMonth(rows, "May 2020", "January 2027"), gridMonth([], "", "January 2027")]).toEqual(["December 2026", "December 2026", "November 2026", null]);
  });
});
