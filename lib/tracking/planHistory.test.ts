import { describe, expect, it } from "vitest";
import type { Cell } from "./engine";
import { BOX_PLAN_COLS, TX_PLAN_COLS } from "./engine/inputs/tables";
import { planDayWords } from "@/lib/domain/planDays";
import { monthPlansOf, planFileOf, type PlanAudit, type StoredPlanRow } from "./planHistory";

const tx = (mo: string, qty: number, month = "Dec-2026", bom = "B1"): Cell[] => { const c: Cell[] = Array(20).fill(""); c[TX_PLAN_COLS.month] = month; c[TX_PLAN_COLS.mo] = mo; c[TX_PLAN_COLS.qty] = qty; c[TX_PLAN_COLS.bom] = bom; return c; };
const row = (id: number, cells: Cell[], came: string | null = null, file: string | null = null): StoredPlanRow => ({ id, tab: "TX", line: "TR", cells, came, file });
const was = (rowId: number, day: string, before: Cell[], after: Cell[], more: Partial<PlanAudit> = {}): PlanAudit => ({ rowId, day, action: "update", fields: [], before, after, file: null, reason: null, ...more });
const DAY = "2026-12-22";

describe("month plans (made-up orders)", () => {
  const files = "11-2026 Rev_9.xlsx; 12-2026 Rev_9.xlsx";
  const rows = [
    row(1, tx("X/MO/1", 10)), // the sheet's
    row(2, tx("X/MO/2", 5), "2026-12-09", files), // added by a file
    row(3, tx("X/MO/3", 0)), // cancelled
    row(4, tx("X/MO/4", 8)), // moved here from November
    row(5, tx("X/MO/5", 3), "2026-12-23", "typed through the API"), // after the day asked
    row(6, tx("Plan MO", 0)), // the sheet's heading
  ];
  const audit = [
    was(1, "2026-12-14", tx("X/MO/1", 12), tx("X/MO/1", 10), { reason: "customer" }),
    was(3, "2026-12-14", tx("X/MO/3", 7), tx("X/MO/3", 0)),
    was(4, "2026-12-15", tx("X/MO/4", 8, "Nov-2026"), tx("X/MO/4", 8)),
    was(1, "2026-12-23", tx("X/MO/1", 10), tx("X/MO/1", 11)),
  ];
  const orders = [{ planned: 10, made: 12, late: false }, { planned: 5, made: 1, late: true }, { planned: 8, made: 0, late: false }].map((o) => ({ line: "TR" as const, month: "December 2026", ...o }));
  const [plan, ...rest] = monthPlansOf(rows, audit, orders, DAY);

  it("counts an added, a changed, a cancelled and a moved order", () => {
    expect(rest).toEqual([]);
    expect(plan).toMatchObject({ month: "December 2026", orders: 3, planned: 23, made: 11, left: 12, late: 1, added: 1, changed: 3, cancelled: 1, fromSheet: 3, later: 1, file: "12-2026 Rev_9", came: "2026-12-09", typed: "2026-12-15" });
  });
  it("keeps the units each day put on the plan or took off it, what came after the day apart", () => {
    // 4 came from November with its 8, 3 was cancelled and 1 cut by 2; 5 and 1's own correction are of the 23rd
    expect(plan.grew).toEqual([{ day: "2026-12-09", units: 5 }, { day: "2026-12-14", units: -9 }, { day: "2026-12-15", units: 8 }, { day: "", units: 4 }]);
  });
  it("says each day in words, the newest first, up to the day asked", () => {
    expect(plan.days.map((d) => [d.day, planDayWords(d)])).toEqual([
      ["2026-12-15", "1 order moved here from an earlier plan"], ["2026-12-14", "1 order corrected. 1 order cancelled"], ["2026-12-09", "1 order added, 5 units"],
    ]);
    expect(plan.days[1].moves).toEqual([
      { kind: "changed", mo: "X/MO/1", units: 10, words: "Quantity from 12 to 10", reason: "customer", fields: ["Quantity"], was: 12 }, { kind: "cancelled", mo: "X/MO/3", units: 7, words: "Was 7", reason: "", fields: ["Quantity"], was: 7 },
    ]);
    expect(plan.days[0].moves[0].words).toBe("Came from November 2026");
  });
  it("keeps an order added by a file on that file's plan after it moved", () => {
    const at = [{ ...was(7, "2026-12-09", [], tx("X/MO/7", 4, "Nov-2026")), action: "insert" as const, before: null, file: "11-2026 Rev_9.xlsx" }, was(7, "2026-12-15", tx("X/MO/7", 4, "Nov-2026"), tx("X/MO/7", 4), { file: "typed through the API" })];
    const [dec, nov] = monthPlansOf([row(7, tx("X/MO/7", 4), "2026-12-09", "11-2026 Rev_9.xlsx")], at, [], DAY);
    expect(dec).toMatchObject({ month: "December 2026", added: 0, changed: 1, file: null, typed: "2026-12-15" });
    expect([dec.grew, nov.grew]).toEqual([[{ day: "2026-12-15", units: 4 }], [{ day: "2026-12-09", units: 4 }, { day: "2026-12-15", units: -4 }]]);
    expect(nov).toMatchObject({ month: "November 2026", added: 1, changed: 0, file: "11-2026 Rev_9", came: "2026-12-09" });
  });
  it("names a field it has no words for", () => {
    const [p] = monthPlansOf([rows[0]], [was(1, "2026-12-14", tx("X/MO/1", 10), tx("X/MO/1", 10), { fields: ["Remarks"] })], [], DAY);
    expect(p.days[0].moves[0].words).toBe("Remarks");
  });
  it("reads a box plan by its own columns", () => {
    const c: Cell[] = Array(9).fill(""); c[BOX_PLAN_COLS.month] = "Dec-2026"; c[BOX_PLAN_COLS.mo] = "X/MO/9"; c[BOX_PLAN_COLS.qty] = 40;
    expect(monthPlansOf([{ id: 9, tab: "MB", line: "MB", cells: c, came: "2026-12-17", file: "typed through the API" }], [], [], DAY)[0]).toMatchObject({ line: "MB", added: 1, file: null, typed: "2026-12-17" });
  });
  it("a typed order has no file", () => {
    expect([planFileOf("typed through the API", "December 2026"), planFileOf(null, ""), planFileOf("a.xlsx", "")]).toEqual([null, null, "a"]);
  });
});
