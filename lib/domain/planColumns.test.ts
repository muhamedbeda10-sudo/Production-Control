import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  PLAN_FIELDS, checkColumnMap, columnMapView, oddMos, planColumnsAnswer, planColumnsFormat, planColumnsPrompt, sheetTop, shownOf, type PlanColumnsKind,
} from "./planColumns";
import { colLetters } from "../tracking/sheetInputs";
import { COLS, readTxPlanSheet } from "../tracking/planUpload";
import { HEAD, NEEDS, readBoxPlanSheet } from "../tracking/boxPlanUpload";

// The AI's column map for a plan file whose layout changed (#248, ADR 0028): the AI only says which column is which;
// the readers read every figure with the checked map. Fixtures: Beda's December plan files (sent 10-12).

const root = new URL("../../", import.meta.url);
const load = (name: string) => JSON.parse(readFileSync(new URL(`data/tracking/${name}`, root), "utf8")) as { sheet: string; grid: unknown[][] };
const tx = load("tx-plan-12-2026-rev2.json"), lv = load("lv-plan-12-2026-rev1.json"), mb = load("mb-plan-12-2026.json");

/** The file as the planning department might change it: a column put in front, the headers renamed, a title row on top. */
const reshaped = (grid: unknown[][]) => [
  ["Production Plan"],
  ...grid.map((r, i) => [i === 0 ? "Line" : "", ...r.map((v) => (i === 0 && typeof v === "string" ? `${v.trim()} (col)` : v))]),
];
/** The usual columns of each file, as letters, moved one to the right (the column put in front). */
const USUAL: Record<PlanColumnsKind, Record<string, string>> = {
  TX: { soi: "B", urgent: "C", cust: "D", fg: "E", mo: "F", bom: "G", kva: "H", kv: "I", type: "J", pt: "K", sec: "L", qty: "M", fins: "N", tank: "O", core: "P", rem: "Q" },
  LV: { soi: "B", product: "E", fg: "F", mo: "H", bom: "I", sec: "J", qty: "K", osp: "L" },
  MB: { soi: "B", product: "E", fg: "F", mo: "G", sec: "H", qty: "I", osp: "J" },
};
const next = (c: string) => colLetters(c.charCodeAt(0) - 64);
const answerFor = (kind: PlanColumnsKind) => ({ columns: Object.fromEntries(Object.entries(USUAL[kind]).map(([k, c]) => [k, next(c)])), firstRow: 4, note: "" });

describe("ADR 0028: the column map is checked against the sheet", () => {
  it("takes letters, keeps the fields the sheet has, and the 0-based start row", () => {
    const got = checkColumnMap("LV", { columns: { ...USUAL.LV, osp: null }, firstRow: 3 }, shownOf(lv.grid));
    expect(got).toEqual({ map: { cols: { soi: 1, product: 4, fg: 5, mo: 7, bom: 8, sec: 9, qty: 10 }, first: 2 } });
  });
  it("refuses a map without a needed field, two fields on one column, a column off the sheet, or the orders on row 1", () => {
    const bad = checkColumnMap("MB", { columns: { ...USUAL.MB, qty: null, fg: "G", soi: "ZZ" }, firstRow: 1 }, shownOf(mb.grid));
    expect("problems" in bad && bad.problems).toEqual([
      "no column for SOI", "MO and FG Code are both column G", "no column for Planned Qty", "the row the orders start on is not in the sheet",
    ]);
    expect(checkColumnMap("TX", null, shownOf(tx.grid))).toMatchObject({ problems: expect.arrayContaining(["no column for MO"]) });
  });
  it("points only where the AI looked: letters, inside the columns and rows it was shown", () => {
    const shown = shownOf(tx.grid);
    expect(shown).toEqual({ width: 18, rows: 12 });
    const a = { columns: { ...USUAL.TX }, firstRow: 3 };
    expect(checkColumnMap("TX", a, shown)).toHaveProperty("map");
    expect(checkColumnMap("TX", { ...a, firstRow: 13 }, shown)).toEqual({ problems: ["the row the orders start on is not in the sheet"] });
    expect(checkColumnMap("TX", { ...a, columns: { ...a.columns, mo: 5 } }, shown)).toEqual({ problems: ["no column for MO"] });
    const offSheet = checkColumnMap("TX", { ...a, columns: { ...a.columns, rem: "S" } }, shown); // an optional field off the sheet: left out
    expect("map" in offSheet && offSheet.map.cols).not.toHaveProperty("rem");
    expect(checkColumnMap("TX", { ...a, columns: { ...a.columns, qty: "T" } }, shown)).toEqual({ problems: ["no column for QTY"] });
  });
  it("a map read into another plan's MOs is caught", () => {
    expect(oddMos("TX", ["PF01/MO/45280", "PF01/MO/39523-002"])).toEqual([]);
    expect(oddMos("TX", ["SF01/MO/18692", "PF01/MO/1"])[0]).toMatch(/^1 MO not like PF01\/MO\/… \(SF01\/MO\/18692\)/);
    expect(oddMos("MB", ["SF01/MO/16637"])).toEqual([]);
  });
});

describe("the AI is asked for exactly the fields each reader takes", () => {
  it("TX: the reader's columns; LV / MB: the reader's fields, the needed ones required", () => {
    expect(PLAN_FIELDS.TX.map((f) => f.key)).toEqual(Object.keys(COLS));
    for (const line of ["LV", "MB"] as const) {
      const keys = PLAN_FIELDS[line].map((f) => f.key);
      expect(keys.every((k) => k in HEAD)).toBe(true);
      expect(PLAN_FIELDS[line].filter((f) => f.required).map((f) => f.key).sort()).toEqual([...NEEDS[line]].sort());
    }
  });
});

describe("what the AI is asked and how its answer is read", () => {
  it("shows the top rows by column letter and lists the plan's fields", () => {
    expect(sheetTop([["SN", null, "MO"], [], [1, "  a\n b ", 3]])).toBe("row 1: A: SN | C: MO\nrow 2: (blank)\nrow 3: A: 1 | B: a b | C: 3");
    const p = planColumnsPrompt("MB", mb.sheet, mb.grid);
    for (const f of PLAN_FIELDS.MB) expect(p).toContain(`- ${f.key}: ${f.label}`);
    expect(p).toContain("row 1: A: SN | B: SOI");
    expect(p.split("\n").filter((l) => l.startsWith("row ")).length).toBe(12);
  });
  it("asks for every field of the plan, by name", () => {
    const f = planColumnsFormat("TX");
    expect(f.schema.properties.columns.required).toEqual(PLAN_FIELDS.TX.map((x) => x.key));
  });
  it("reads the JSON answer; a refusal, a cut-short answer or bad JSON is no answer", () => {
    const text = (t: string, stop = "end_turn") => ({ stop_reason: stop, content: [{ type: "text", text: t }] });
    expect(planColumnsAnswer(text('{"columns":{"mo":" g ","qty":null,"fg":""},"firstRow":3,"note":"ok"}'))).toEqual({ columns: { mo: " g ", qty: null, fg: null }, firstRow: 3, note: "ok" });
    expect(planColumnsAnswer(text("{}", "refusal"))).toBeNull();
    expect(planColumnsAnswer(text('{"columns":', "max_tokens"))).toBeNull();
    expect(planColumnsAnswer(text("not json"))).toBeNull();
  });
  it("shows each field with its column and that column's header", () => {
    const g = reshaped(lv.grid), got = checkColumnMap("LV", answerFor("LV"), shownOf(g));
    if (!("map" in got)) throw new Error("map refused");
    const view = columnMapView("LV", got.map, g);
    expect(view.find((v) => v.field === "MO")).toEqual({ field: "MO", column: "I", header: "MO (col)" });
  });
});

describe("ADR 0028: a changed file is read with the map exactly as the usual file is read without it", () => {
  const cases: [PlanColumnsKind, { sheet: string; grid: unknown[][] }][] = [["TX", tx], ["LV", lv], ["MB", mb]];
  const read = (kind: PlanColumnsKind, grid: unknown[][], sheet: string, map?: Parameters<typeof readTxPlanSheet>[3]) =>
    kind === "TX" ? readTxPlanSheet(grid, sheet, "", map) : readBoxPlanSheet(kind, grid, sheet, "", map);
  for (const [kind, file] of cases) {
    it(`${kind}: refused for its layout, then the same orders with the AI's columns`, () => {
      const usual = read(kind, file.grid, file.sheet);
      expect(usual.issues).toEqual([]);
      const g = reshaped(file.grid);
      const refused = read(kind, g, file.sheet);
      expect(refused.layout).toBe(true);
      expect(refused.lines).toEqual([]);
      const got = checkColumnMap(kind, answerFor(kind), shownOf(g));
      if (!("map" in got)) throw new Error(got.problems.join("; "));
      const withMap = read(kind, g, file.sheet, got.map);
      expect(withMap.issues).toEqual([]);
      expect(withMap.lines).toEqual(usual.lines);
      expect(withMap.layout).toBeUndefined();
    });
  }
  it("a map that misses an optional column leaves those cells blank", () => {
    const g = reshaped(tx.grid), a = answerFor("TX");
    const got = checkColumnMap("TX", { ...a, columns: { ...a.columns, rem: null } }, shownOf(g));
    if (!("map" in got)) throw new Error("map refused");
    const f = readTxPlanSheet(g, tx.sheet, "", got.map);
    expect(f.issues).toEqual([]);
    expect(f.lines.every((l) => l[54] === "")).toBe(true);
  });
});
