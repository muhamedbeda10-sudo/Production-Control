import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG, type Cell, type TrackInputs, type TrackOutput } from ".";
import { readInputsFile } from "../numberLock";
import { balParse, moKey, partNos } from "./inputs/text";
import { CALC_COLS, LOG_COLS, stageRows } from "./inputs/tables";
import { msnBom, near1 } from "./mtr";
import { txFinish } from "./stages";
import { eomonth, monthValue } from "./dates";

// H5 S2: one test per rule, named with its decision row (planner/01_Decisions_Log.csv). The rules run on the repo
// fixture (the sheet's last state, report day 08-12) changed only where the rule needs it, so each test reads like
// the decision: "a record that names an MO lands on that MO", not like a column of a sheet.

const base = readInputsFile(fileURLToPath(new URL("../../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const RD = base.rd as number;
const run = (inp: TrackInputs) => ENG.computeAll(structuredClone(inp));
const baseOut = run(base);

// the orders grid's columns (core.ts ordersGrid), by name
const OC = { key: 0, line: 1, soi: 3, mo: 4, fg: 7, planned: 8, planMonth: 9, due: 10, planStatus: 11, done: 12, status: 21, achievement: 22, remaining: 24 } as const;
type OrderView = { [K in keyof typeof OC]: Cell };
const ordersOf = (out: TrackOutput): OrderView[] =>
  (out.orders as Cell[][]).map((r) => Object.fromEntries(Object.entries(OC).map(([k, i]) => [k, r[i]])) as OrderView);
const orderBy = (out: TrackOutput, key: Cell) => ordersOf(out).find((o) => o.key === key)!;

/** The plan cell of an MO x component x stage (the stage rows give its column). */
function cellOf(inp: TrackInputs, out: TrackOutput, key: Cell, stage: string, part: string): Cell | undefined {
  const line = String(orderBy(out, key).line) === "TX" ? "TX" : String(orderBy(out, key).line) === "MB" ? "MB" : "LV";
  const P = out.PLAN[line];
  const stageRow = stageRows(inp.calc).find((c) => c.moKey === key && c.stage === stage && c.part === part);
  if (!stageRow) return undefined; // the model has no such part x stage
  const ri = inp.plans[line].findIndex((r) => r[P.key] === key);
  return out.plans[line].grid[ri - 3][Number(stageRow.planCol) - P.doneFrom];
}

/** A Log record (the Log tab's columns come from the parse layer, nowhere else). */
function record(f: Partial<Record<keyof typeof LOG_COLS, Cell>>): Cell[] {
  const row: Cell[] = Array(11).fill("");
  for (const [k, v] of Object.entries(f)) row[LOG_COLS[k as keyof typeof LOG_COLS]] = v as Cell;
  return row;
}
const withLog = (...rows: Cell[][]): TrackInputs => ({ ...structuredClone(base), log: [...structuredClone(base.log), ...rows] });

/** A TX order in progress whose Painting of `part` still has room, oldest first. */
function txOpen(part: string) {
  return ordersOf(baseOut).filter((o) => o.line === "TX" && o.status !== "Completed")
    .find((o) => { const v = cellOf(base, baseOut, o.key, "Painting", part); return typeof v === "number" && v < Number(o.planned); })!;
}

describe("the stored tables' layout (the parse layer is the only place that knows it)", () => {
  // Pinned with literal positions: a slip in LOG_COLS / CALC_COLS would otherwise move the engine and these tests together.
  it("Log and Calc columns", () => {
    expect(LOG_COLS).toEqual({ date: 0, shift: 1, stage: 2, machine: 3, fg: 4, part: 5, qty: 6, note: 7, partsNo: 8, mo: 9, bom: 10 });
    expect(CALC_COLS).toEqual({ moKey: 0, tab: 2, planCol: 3, stage: 5, part: 6, opening: 7 });
  });
  it("a short Calc row keeps its missing cells missing (not blank)", () => {
    expect(stageRows([["k", "", "TX", 30, "Cutting"]])[0]).toEqual({ moKey: "k", tab: "TX", planCol: 30, stage: undefined, part: undefined, opening: undefined });
  });
});

describe("placement of a record on the MOs", () => {
  /** Painting of `part` over every TX MO of one FG (whole components; Delivery is a floor under it, D136). */
  const fgTotal = (out: TrackOutput, fg: Cell, part: string) =>
    ordersOf(out).filter((x) => x.line === "TX" && x.fg === fg).reduce((t, x) => t + Number(cellOf(base, out, x.key, "Painting", part) || 0), 0);

  it("D133: a record that names an MO lands on that MO", () => {
    const o = txOpen("Tank");
    const out = run(withLog(record({ date: RD, shift: "Day", stage: "Painting", fg: o.fg, part: "Tank", qty: 1, mo: o.mo })));
    expect(out.logIJ[base.log.length]).toEqual(["✓", "TX", `${o.mo} ×1`]);
  });

  it("D133: a record of a BoM the FG does not have counts on no MO", () => {
    const o = txOpen("Tank");
    const out = run(withLog(record({ date: RD, shift: "Day", stage: "Painting", fg: o.fg, part: "Tank", qty: 5, bom: "NO-SUCH-BOM" })));
    expect(out.logIJ[base.log.length][0]).toMatch(/^⚠ BOM not in plan/);
    expect(fgTotal(out, o.fg, "Tank")).toBe(fgTotal(baseOut, o.fg, "Tank"));
  });

  it("D133: records with the FG only land on the MOs of that FG in plan order, never back to an older one", () => {
    const o = txOpen("Tank");
    const n = 12, recs = Array.from({ length: n }, () => record({ date: RD, shift: "Day", stage: "Painting", fg: o.fg, part: "Tank", qty: 1 }));
    const out = run(withLog(...recs));
    const fgMOs = ordersOf(baseOut).filter((x) => x.line === "TX" && x.fg === o.fg).map((x) => String(x.mo));
    const landed = recs.map((_, k) => String(out.logIJ[base.log.length + k][2]).replace(/ ×\d+$/, "")).filter((m) => fgMOs.includes(m));
    expect(landed.length).toBeGreaterThan(0);
    const ranks = landed.map((m) => fgMOs.indexOf(m));
    expect(ranks).toEqual([...ranks].sort((x, y) => x - y)); // never back to an older MO once it is full
  });
});

describe("pieces done per stage", () => {
  it("D148: on a transformer, bending is the cutting figure", () => {
    for (const o of ordersOf(baseOut).filter((x) => x.line === "TX").slice(0, 30)) {
      for (const part of ["Top Cover", "Tank", "Cable Box"]) {
        const cut = cellOf(base, baseOut, o.key, "Cutting", part), bent = cellOf(base, baseOut, o.key, "Bending", part);
        if (typeof cut === "number" && typeof bent === "number") expect(bent).toBe(cut);
      }
    }
  });

  it("D131: a painted TX tank has its fins welded", () => {
    for (const o of ordersOf(baseOut).filter((x) => x.line === "TX")) {
      const tank = cellOf(base, baseOut, o.key, "Painting", "Tank"), fins = cellOf(base, baseOut, o.key, "Welding", "Fins");
      if (typeof tank === "number" && typeof fins === "number") expect(fins).toBeGreaterThanOrEqual(Math.min(tank, Number(o.planned)));
    }
  });

  it("D136: a later stage done means the earlier stages of that part are done (pieces never fall back along the route)", () => {
    for (const o of ordersOf(baseOut).filter((x) => x.line === "TX")) {
      for (const part of ["Top Cover", "Tank", "Cable Box"]) {
        const w = cellOf(base, baseOut, o.key, "Welding", part), p = cellOf(base, baseOut, o.key, "Painting", part);
        if (typeof w === "number" && typeof p === "number") expect(w).toBeGreaterThanOrEqual(p);
      }
    }
  });

  it("a component ends at its finishing stage: Core Frame and Fins at Welding, the rest at Painting", () => {
    expect([txFinish("Core"), txFinish("Fins"), txFinish("Tank"), txFinish("Mono Frame")]).toEqual(["Welding", "Welding", "Painting", ""]);
  });
});

describe("done, remaining, achievement, status", () => {
  it("D115 + D221: an MO's achievement is between 0 and 1, 1 when completed, and Remaining = Planned - Done", () => {
    for (const o of ordersOf(baseOut)) {
      if (o.achievement !== "") expect(Number(o.achievement)).toBeGreaterThanOrEqual(0);
      if (o.achievement !== "") expect(Number(o.achievement)).toBeLessThanOrEqual(1);
      expect(o.remaining).toBe(Math.max(0, Number(o.planned) - Number(o.done)));
      if (o.line === "TX" && o.status === "Completed" && Number(o.done) >= Number(o.planned)) expect(o.achievement).toBe(1);
    }
  });

  it("D118: an LV / MB order is due at the end of its plan month", () => {
    for (const o of ordersOf(baseOut).filter((x) => x.line !== "TX" && typeof x.planMonth === "string" && /^[A-Z][a-z]{2}-\d{4}$/.test(String(x.planMonth)))) {
      expect(o.due).toBe(eomonth(monthValue(o.planMonth)!));
    }
  });

  it("D122: a TX MO that is not in the weekly sheet in force is never delayed", () => {
    const late = ordersOf(baseOut).find((o) => o.line === "TX" && o.status === "Delayed")!;
    const inp = structuredClone(base);
    inp.weekly = inp.weekly.filter((r) => moKey(r[1]) !== moKey(late.mo));
    expect(orderBy(run(inp), late.key).status).not.toBe("Delayed");
  });
});

describe("MTR supply (RULE 3, card 07-12 13:52)", () => {
  it("an MSN one character away from exactly one BoM of the project is read as that BoM", () => {
    expect(near1("12007e13m13", "12007e13m18")).toBe(true);
    expect(msnBom("12007E13M18", ["12007e13m13", "14002e11m11"])).toEqual({ bom: "12007e13m13", flag: "typo" });
    expect(msnBom("12007E13M13", ["12007e13m13", "14002e11m11"])).toEqual({ bom: "12007e13m13", flag: "" });
    expect(msnBom("XX", ["12007e13m13", "14002e11m11"])).toEqual({ bom: "", flag: "other" });
    expect(msnBom("", ["12007e13m13"])).toEqual({ bom: "12007e13m13", flag: "" }); // a one-BoM project: nothing to review
  });
});

describe("what people type", () => {
  it("Parts # '1, 3-5' is parts 1, 3, 4, 5; unreadable text is null", () => {
    expect(partNos("1, 3-5")).toEqual([1, 3, 4, 5]);
    expect(partNos("a-b")).toBeNull();
    expect(partNos("")).toEqual([]);
  });

  it("D122: a weekly balance remark names its components and week ('13 CF & 32 TN BLNCE FRM WEEK-47')", () => {
    expect(balParse("13 CF & 32 TN BLNCE FRM WEEK-47", 5)).toEqual({ comp: { CF: 13, TN: 32 }, from: "W47" });
    expect(balParse("BALANCE", 4)).toEqual({ comp: { CF: 4, TC: 4, TN: 4, CB: 4 }, from: "" });
    expect(balParse("urgent", 4)).toBeNull();
  });
});
