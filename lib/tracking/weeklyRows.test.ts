import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, weeklyPlanLines, type Cell, type TrackInputs } from "./engine";
import { parseWeeklyPlan } from "@/lib/domain/importPlan";
import { engineWeeklyTracker } from "./engineWeekly";
import { weeklyPlanRows, weeklyPlansOf } from "./weeklyRows";

// A weekly plan imported on Orders reaches the engine (ADR 0029, #253): the sheet's rows become the engine's Weekly Plan
// rows, and the week they bring is the one in force from its Saturday on.

const HEAD = ["BOM", "SOI", "MO", "Description", "Required", ...Array.from({ length: 6 }, () => ["CF", "TC", "TN", "CB"]).flat(), "REMARKS"];
/** A weekly sheet: rows 1-3 blank, the CF/TC/TN/CB header on row 4, data from row 6. `days`: [day, CF, TC, TN, CB]. */
function sheet(rows: { bom?: string; soi: string; mo: string; req: number; days?: [number, number, number, number, number][]; remark?: string }[]): unknown[][] {
  return [[], [], [], HEAD, [], ...rows.map((r) => {
    const out: unknown[] = [r.bom ?? "", r.soi, r.mo, "Transformer", r.req, ...Array(24).fill(""), r.remark ?? ""];
    for (const [d, ...q] of r.days ?? []) q.forEach((v, k) => { if (v) out[5 + 4 * d + k] = v; });
    return out;
  })];
}

describe("ADR 0029: weeklyPlanRows", () => {
  it("one row per day cell with a quantity; a balance row for a remark or a row with no day cell (the sheet's rule)", () => {
    const parsed = parseWeeklyPlan(sheet([
      { bom: "B1", soi: "S1", mo: "MO/1", req: 10, days: [[0, 5, 0, 0, 0], [1, 0, 5, 5, 0]] },
      { soi: "S2", mo: "MO/2", req: 3, days: [[2, 0, 0, 0, 3]], remark: "3 CF BALANCE FROM WEEK-49" },
      { soi: "", mo: "MO/3", req: 7 },
    ]));
    // 46368 = Sat 12-12-2026, the plan's first oven day
    // each row ends with the order row's description and required quantity and the plan's first oven day (ADR 0084)
    const T = (req: number): Cell[] => ["Transformer", req, 46368];
    expect(weeklyPlanRows(parsed.lines, 50, 46368)).toEqual([
      [50, "MO/1", "S1", "B1", 46368, "CF", 5, "", ...T(10)],
      [50, "MO/1", "S1", "B1", 46369, "TC", 5, "", ...T(10)],
      [50, "MO/1", "S1", "B1", 46369, "TN", 5, "", ...T(10)],
      [50, "MO/2", "S2", "B1", 46370, "CB", 3, "", ...T(3)],
      [50, "MO/2", "S2", "B1", "", "BAL", 3, "3 CF BALANCE FROM WEEK-49", ...T(3)],
      [50, "MO/3", "", "B1", "", "BAL", 7, "", ...T(7)],
    ]);
  });

  it("an MO on two rows keeps its rows apart (the engine adds their days up)", () => {
    const parsed = parseWeeklyPlan(sheet([
      { bom: "B1", soi: "S1", mo: "MO/1", req: 10, days: [[0, 4, 0, 0, 0]] },
      { soi: "S1", mo: "MO/1", req: 10, days: [[0, 6, 0, 0, 0]] },
    ]));
    expect(weeklyPlanRows(parsed.lines, 50, 46368).map((r) => r[6])).toEqual([4, 6]);
    expect(parsed.orders.find((o) => o.item === "CF")?.targetQty).toBe(10); // the plan's order total, as before
  });
});

describe("ADR 0084: weeklyPlansOf gives the plan back from its rows", () => {
  const parsed = parseWeeklyPlan(sheet([
    { bom: "B1", soi: "S1", mo: "MO/1", req: 10, days: [[0, 5, 0, 0, 0], [1, 0, 5, 5, 0]] },
    { soi: "S2", mo: "MO/2", req: 3, days: [[2, 0, 0, 0, 3]], remark: "3 CF BALANCE FROM WEEK-49" },
    { soi: "", mo: "MO/3", req: 7 },
    // an MO on two rows, the second with a remark of its own and a larger requirement
    { bom: "B2", soi: "S4", mo: "MO/4", req: 4, days: [[0, 4, 0, 0, 0]] },
    { soi: "S4", mo: "MO/4", req: 6, days: [[3, 2, 0, 0, 0]], remark: "2 CF BALANCE" },
  ]));
  const rows = weeklyPlanRows(parsed.lines, 50, 46368);
  const sheetRow: Cell[] = [49, "MO/9", "S9", "B9", 46361, "CF", 5, ""];

  it("the orders and oven days the import made, and the plan's first oven day", () => {
    const plans = weeklyPlansOf([sheetRow, ...rows]);
    expect(plans.map((p) => [p.planNo, p.startDate.toISOString()])).toEqual([[50, "2026-12-12T00:00:00.000Z"]]); // a sheet's week is no plan
    expect(plans[0].orders).toEqual(parsed.orders);
    expect(plans[0].schedules.map(({ ovenDate, ...s }) => s)).toEqual(parsed.schedules);
    expect(plans[0].schedules.map((s) => s.ovenDate.toISOString().slice(0, 10))).toEqual(parsed.schedules.map((s) => ["2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"][s.dayOffset]));
  });

  it("a voided row reads blank: the week's rows in force only", () => {
    const blank = rows.map((r) => r.map(() => ""));
    expect(weeklyPlansOf(blank)).toEqual([]);
  });
});

describe("ADR 0029: an imported week on the engine (fixture of 09-12, W31-W49)", () => {
  const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
  // W50: MO 48311 (in the TX plan, not in W49, nothing made) promised on Sat 12-12; MO 36609 (Delayed on W49's balance) not in it.
  // Both owe what earlier sheets dated, so the sheet that forgot them carries it anyway (ADR 0049).
  const w50 = weeklyPlanRows(parseWeeklyPlan(sheet([{ bom: "B1", soi: "S01328-33", mo: "PF01/MO/48311", req: 2, days: [[0, 2, 2, 2, 2]] }])).lines, 50, 46368);
  const run = (weekly: Cell[][], rd: number) => {
    const out = ENG.computeAll({ ...inp, weekly, rd, shift: "Shift: Day + Night" });
    const of = (mo: string) => out.result.orders.find((o) => o.mo === mo)!;
    return { wk: out.dash.raw.wk, delayed: out.result.orders.filter((o) => o.status === "Delayed").length, of };
  };

  it("without the import the engine stays on W49 after its week", () => {
    const r = run(inp.weekly, 46369);
    expect(r.wk).toBe(49);
    expect(r.of("PF01/MO/36609").status).toBe("Delayed");
    expect(r.of("PF01/MO/48311").status).toBe("Delayed"); // W45's 2 units, carried to W48, forgotten by W49
  });

  it("with it, W50 is in force from Sat 12-12: its oven days make Delayed, and an MO it forgot stays Delayed", () => {
    const before = run(inp.weekly, 46369), r = run([...inp.weekly, ...w50], 46369);
    expect(before.of("PF01/MO/48311").dueDate).not.toBe(46368);
    expect(r.wk).toBe(50);
    expect(r.of("PF01/MO/48311")).toMatchObject({ status: "Delayed", dueDate: 46368 });
    expect(r.of("PF01/MO/36609").status).toBe("Delayed"); // not in W50: W49's balance is still owed
  });

  it("the days before W50 keep their figures (the import only adds a week)", () => {
    const a = ENG.computeAll({ ...inp, rd: 46365, shift: "Shift: Day + Night" }).result;
    const b = ENG.computeAll({ ...inp, weekly: [...inp.weekly, ...w50], rd: 46365, shift: "Shift: Day + Night" }).result;
    expect(b.orders).toEqual(a.orders);
  });

  it("the Weekly view opens on W50 from its Saturday", () => {
    const t = engineWeeklyTracker(weeklyPlanLines([...inp.weekly, ...w50]), [], null, 46368);
    expect(t.planNo).toBe(50);
  });
});
