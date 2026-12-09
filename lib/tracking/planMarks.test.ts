import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { markItems, markRules, unbackedComponents } from "./planMarks";

const row = (bom: string, over: Record<number, Cell> = {}): Cell[] => {
  const r: Cell[] = Array(56).fill("");
  r[7] = "PF01/MO/1"; r[8] = bom;
  for (const [k, v] of Object.entries(over)) r[Number(k)] = v;
  return r;
};
const dash = (from: number, n = 5) => Object.fromEntries(Array.from({ length: n }, (_, i) => [from + i, "-"]));
const pmap = [["TX", "A1", "Core"], ["TX", "A1", "Top Cover"], ["TX", "A1", "Tank"], ["LV", "A1", "Cable Box"]];

describe("markItems: '-' on the items a model does not have (D216)", () => {
  it("takes the Parts Map: a component with no line for the BoM is '-', the others stay blank", () => {
    const m = markItems(row("A1"), markRules([], pmap));
    expect(m.marked).toEqual(["Cable Box", "Mono Box", "Arrester Bracket"]);
    expect(m.row.slice(21, 36).every((v) => v === "")).toBe(true);
    expect(m.row.slice(36, 51).every((v) => v === "-")).toBe(true);
    expect(m.row.slice(51, 54)).toEqual(["", "", ""]);
  });

  it("an order of the same BoM already in the plan wins over the map, Fins / Mono Frame / Drain included", () => {
    const sib = row("A1", { ...dash(26), ...dash(51, 3) });
    const m = markItems(row("a1 "), markRules([sib], pmap));
    expect(m.marked).toEqual(["Top Cover", "Fins", "Mono Frame", "Drain Valve"]);
  });

  it("only what every order of the BoM shares; OSP and an existing '-' stay as they are", () => {
    const rules = markRules([row("B", { ...dash(41), ...dash(46) }), row("B", dash(46))], []);
    const m = markItems(row("B", { 46: "OSP", 47: "OSP", 48: "OSP", 49: "OSP", 50: "OSP" }), rules);
    expect(m.marked).toEqual([]);
    expect(m.row[46]).toBe("OSP");
  });

  it("a dry-type order has no fins; a part-marked component gets '-' on its blank cells", () => {
    const m = markItems(row("A1", { 11: "Dry", 36: "OSP" }), markRules([], pmap));
    expect(m.marked).toEqual(["Cable Box", "Mono Box", "Arrester Bracket", "Fins"]);
    expect(m.row.slice(36, 41)).toEqual(["OSP", "-", "-", "-", "-"]);
    expect(unbackedComponents(row("A1", { 36: "OSP" }), markRules([], pmap))).toEqual(["Cable Box", "Mono Box", "Arrester Bracket"]);
  });

  it("leaves a BoM nothing knows as it is and says so", () => {
    const m = markItems(row("ZZ"), markRules([], pmap));
    expect(m).toMatchObject({ unknownBom: true, marked: [] });
    expect(unbackedComponents(row("ZZ"), markRules([], pmap))).toHaveLength(6);
  });
});

// The live list on 09-12: the sheet's inputs + D214 (31 new orders) + D216 (their marks), rebuilt from the two scripts.
describe("the TX plan after D214 + D216", () => {
  const root = new URL("../../", import.meta.url);
  const sql = (f: string) => readFileSync(new URL(`scripts/data-changes/${f}`, root), "utf8").split("\n");
  const json = (l: string, re: RegExp) => { const m = re.exec(l); return m ? JSON.parse(m[1]) : null; };
  let inp: TrackInputs, rows: Cell[][], live: Cell[][], calc: Cell[][];
  beforeAll(() => {
    inp = JSON.parse(gunzipSync(readFileSync(new URL("data/tracking/sheet-final-2026-12-09.json.gz", root))).toString());
    const d214 = sql("2026-12-09-tx-plan-d214.sql");
    const ins = d214.map((l) => [Number(/'plan:TX',(\d+),/.exec(l)?.[1]), json(l, /VALUES \('plan:TX',\d+,\$j\$(.*?)\$j\$::jsonb/)] as const).filter(([, r]) => r);
    calc = d214.map((l) => json(l, /SELECT 'calc', m\+\d+, \$j\$(.*?)\$j\$::jsonb/)).filter(Boolean);
    const d216 = new Map(sql("2026-12-09-tx-marks-d216.sql").map((l) => /^INSERT INTO d216 VALUES \('(TX-\d+)', \$j\$.*?\$j\$::jsonb, \$j\$(.*?)\$j\$::jsonb\);$/.exec(l)).filter((m) => m !== null).map((m) => [m![1], JSON.parse(m![2])]));
    rows = inp.plans.TX.map((r, i) => [i >= 85 ? i + 4 : i, r] as const).concat(ins).sort((a, b) => a[0] - b[0]).map(([, r]) => [...r]);
    rows.find((r) => String(r[7]).trim() === "PF01/MO/49412")![14] = 0;
    live = rows.map((r) => d216.get(String(r[55])) ?? r);
  });
  const keyNo = (r: Cell[]) => Number(String(r[55]).slice(3)) || 0;

  it("no new order counts a component that nothing says its model has", () => {
    const rules = markRules(live.slice(3).filter((r) => keyNo(r) < 145), inp.pmap);
    const bad = live.slice(3).filter((r) => keyNo(r) >= 145).map((r) => ({ mo: r[7], missing: unbackedComponents(r, rules) })).filter((x) => x.missing.length);
    expect(bad).toEqual([]);
  });

  it("71 finished, 866 done (the 70 / 861 of the H2 plan + 32694-017 marked as its same-BoM orders), the list and the older orders unchanged", () => {
    const run = (plan: Cell[][]) => { const P = ENG.computeAll({ ...inp, plans: { ...inp.plans, TX: plan }, calc: [...inp.calc, ...calc] }).plans.TX;
      return new Map(plan.slice(3).map((r, k) => [String(r[55]), { mo: String(r[7]).trim(), qty: Number(r[14]) || 0, done: Number(P.sum[k][1]) || 0, status: P.status[k][0] }])); };
    const before = run(rows), after = run(live);
    const all = [...after.values()];
    expect(all.length).toBe(167);
    expect(all.reduce((s, o) => s + o.qty, 0)).toBe(1639);
    expect(all.filter((o) => o.status === "Finished").length).toBe(71);
    expect(all.reduce((s, o) => s + o.done, 0)).toBe(866);
    const of = (mo: string) => all.find((o) => o.mo === `PF01/MO/${mo}`)!;
    expect(of("45406-001")).toMatchObject({ done: 78, status: "Finished" });
    expect(of("45406-003")).toMatchObject({ qty: 21, done: 1 });
    for (const [k, o] of before) if (Number(k.slice(3)) < 145) expect(after.get(k)).toEqual(o);
  });
});
