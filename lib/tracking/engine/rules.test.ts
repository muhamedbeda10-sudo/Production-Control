import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG, mtrDetailsOf, orderPartsOf, type Cell, type TrackInputs, type TrackOutput } from ".";
import { readInputsFile } from "../numberLock";
import { balParse, moKey, partNos } from "./inputs/text";
import { ATT_COLS, CALC_COLS, COUNT_COLS, LOG_COLS, MTR_COLS, PMAP_COLS, mtrLines as mtrLinesOf, partsMapLines, stageRows, weeklyPlanLines } from "./inputs/tables";
import { PLAN } from "./layout";
import { lineGrp, reportStageOf } from "./report/format";
import { shownText } from "../days";
import { eq, isNum } from "./values";
import { msnBom, mtrCounted, mtrItemsOf, near1 } from "./mtr";
import { serialOf } from "../../domain/dates";
import { LV_BENDS_ALONE_FROM } from "../../domain/rules/lvBending";
import { DEFAULT_ROUTING, routingOf } from "../../domain/rules/routing";
const txFinish = (p: string) => routingOf(DEFAULT_ROUTING).finishOf("TX", p);
import { eomonth, isoDay, monthValue } from "./dates";
import { STAGES } from "./layout";
import { weekBacklogOf } from "./weekBacklog";

// H5 S2: one test per rule, named with its ADR (docs/adr/; the old D number in brackets). The rules run on the repo
// fixture (the sheet's last state, report day 08-12) changed only where the rule needs it, so each test reads like
// the decision: "a record that names an MO lands on that MO", not like a column of a sheet.

const base = readInputsFile(fileURLToPath(new URL("../../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const RD = base.rd as number;
const run = (inp: TrackInputs) => ENG.computeAll(structuredClone(inp));
const baseOut = run(base);

type OrderView = { key: Cell; line: Cell; soi: Cell; mo: Cell; fg: Cell; planned: Cell; planMonth: Cell; due: Cell; planStatus: Cell; done: Cell; status: Cell; achievement: Cell; remaining: Cell; rank: number };
const ordersOf = (out: TrackOutput): OrderView[] => out.result.orders.map((o) => ({
  key: o.key, line: o.lineLabel, soi: o.soi, mo: o.mo, fg: o.fgCode, planned: o.plannedQty, planMonth: o.planMonth, due: o.dueDate,
  planStatus: o.planStatus, done: o.done, status: o.status, achievement: o.achievement, remaining: o.remaining, rank: o.rank,
}));
const orderBy = (out: TrackOutput, key: Cell) => ordersOf(out).find((o) => o.key === key)!;

// every test changes the Log or the weekly sheet only: the plans and the stage rows are the fixture's
/** First index per key, like Array.find. */
const firstBy = <T, K>(xs: T[], key: (x: T) => K, val: (x: T, i: number) => number) =>
  xs.reduce((m, x, i) => (m.has(key(x)) ? m : m.set(key(x), val(x, i))), new Map<K, number>());
const planCol = firstBy(stageRows(base.calc), (c) => `${String(c.moKey)}|${String(c.stage)}|${String(c.part)}`, (c) => Number(c.planCol));
const planRow = Object.fromEntries((["TX", "MB", "LV"] as const).map((t) => [t, firstBy(base.plans[t], (r) => r[baseOut.PLAN[t].key], (_, i) => i)]));

/** The plan cell of an MO x component x stage (the stage rows give its column). */
function cellOf(out: TrackOutput, key: Cell, stage: string, part: string): Cell | undefined {
  const line = lineGrp(orderBy(out, key).line), P = out.PLAN[line];
  const pc = planCol.get(`${String(key)}|${stage}|${part}`);
  if (pc === undefined) return undefined; // the model has no such part x stage
  return out.plans[line].grid[planRow[line].get(key)! - 3][pc - P.doneFrom];
}

/** A stored row from named fields (a table's columns come from the parse layer, nowhere else). */
function rowOf<C extends Record<string, number>>(cols: C, f: Partial<Record<keyof C, Cell>>): Cell[] {
  const row: Cell[] = Array(Object.keys(cols).length).fill("");
  for (const [k, v] of Object.entries(f)) row[cols[k as keyof C]] = v as Cell;
  return row;
}
const record = (f: Partial<Record<keyof typeof LOG_COLS, Cell>>) => rowOf(LOG_COLS, f); // a Log record
const withLog = (...rows: Cell[][]): TrackInputs => ({ ...base, log: [...base.log, ...rows] }); // run() clones

/** A TX order in progress whose Painting of `part` still has room, oldest first. */
function txOpen(part: string) {
  return ordersOf(baseOut).filter((o) => o.line === "TX" && o.status !== "Completed")
    .find((o) => { const v = cellOf(baseOut, o.key, "Painting", part); return typeof v === "number" && v < Number(o.planned); })!;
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
    ordersOf(out).filter((x) => x.line === "TX" && x.fg === fg).reduce((t, x) => t + Number(cellOf(out, x.key, "Painting", part) || 0), 0);

  it("ADR 0020 (D133): a record that names an MO lands on that MO", () => {
    const o = txOpen("Tank");
    const out = run(withLog(record({ date: RD, shift: "Day", stage: "Painting", fg: o.fg, part: "Tank", qty: 1, mo: o.mo })));
    expect(out.logIJ[base.log.length]).toEqual(["✓", "TX", `${o.mo} ×1`]);
  });

  it("ADR 0020 (D133): a record of a BoM the FG does not have counts on no MO", () => {
    const o = txOpen("Tank");
    const out = run(withLog(record({ date: RD, shift: "Day", stage: "Painting", fg: o.fg, part: "Tank", qty: 5, bom: "NO-SUCH-BOM" })));
    expect(out.logIJ[base.log.length][0]).toMatch(/^⚠ BOM not in plan/);
    expect(fgTotal(out, o.fg, "Tank")).toBe(fgTotal(baseOut, o.fg, "Tank"));
  });

  it("ADR 0020 (D133): a record that names a BoM lands only on MOs of that BoM, never on another BoM of the FG", () => {
    const P = baseOut.PLAN.TX, bomOf = new Map(base.plans.TX.slice(3).map((r) => [String(r[P.mo]), String(r[P.bom])]));
    const byFg = new Map<string, Set<string>>();
    for (const r of base.plans.TX.slice(3)) if (r[P.fg] !== "" && r[P.bom] !== "") (byFg.get(String(r[P.fg])) ?? byFg.set(String(r[P.fg]), new Set()).get(String(r[P.fg]))!).add(String(r[P.bom]));
    const open = new Set(ordersOf(baseOut).filter((o) => o.line === "TX" && o.status !== "Completed").map((o) => String(o.mo)));
    const hasOpen = (b: string) => [...bomOf].some(([m, x]) => x === b && open.has(m));
    // an FG with one BoM whose MOs still take work and one whose MOs are all finished
    const [fg, boms] = [...byFg].find(([, b]) => [...b].some(hasOpen) && [...b].some((x) => !hasOpen(x)))!;
    const placedOn = (bom: string) => {
      const out = run(withLog(record({ date: RD, shift: "Day", stage: "Painting", fg, part: "Tank", qty: 40, bom })));
      return String(out.logIJ[base.log.length][2]).match(/[A-Z]{2}\d{2}\/MO\/[^\s·]+/g) ?? [];
    };
    const openBom = [...boms].find(hasOpen)!, doneBom = [...boms].find((x) => !hasOpen(x))!;
    const mos = placedOn(openBom);
    expect(mos.length).toBeGreaterThan(0);
    for (const m of mos) expect(bomOf.get(m)).toBe(openBom);
    expect(placedOn(doneBom)).toEqual([]); // its MOs are full: not placed, even though the other BoM has room (Beda 07-12 13:01)
  });

  it("ADR 0020 + 0081 (D133): records with the FG only land on the MOs of that FG in queue order, never back to an earlier one", () => {
    const o = txOpen("Tank");
    const n = 12, recs = Array.from({ length: n }, () => record({ date: RD, shift: "Day", stage: "Painting", fg: o.fg, part: "Tank", qty: 1 }));
    const out = run(withLog(...recs));
    const fgMOs = ordersOf(baseOut).filter((x) => x.line === "TX" && x.fg === o.fg).sort((a, b) => a.rank - b.rank).map((x) => String(x.mo));
    const landed = recs.map((_, k) => String(out.logIJ[base.log.length + k][2]).replace(/ ×\d+$/, "")).filter((m) => fgMOs.includes(m));
    expect(landed.length).toBeGreaterThan(0);
    const ranks = landed.map((m) => fgMOs.indexOf(m));
    expect(ranks).toEqual([...ranks].sort((x, y) => x - y)); // never back to an older MO once it is full
  });
});

describe("ADR 0092: a record that names only a BoM the plan lists under two FGs", () => {
  // the plan as on 13-12: BoM 44004E13M12 under FG-44004 (MO 45409) and TX-44004 (MO 47604-002)
  const P = baseOut.PLAN.TX, o = txOpen("Tank");
  const at = base.plans.TX.findIndex((r) => String(r[P.mo]) === String(o.mo)), bom = String(base.plans.TX[at][P.bom]);
  const twin = [...base.plans.TX[at]]; twin[P.fg] = "TX-TWIN"; twin[P.mo] = "PF01/MO/TWIN-1"; twin[P.key] = "";
  const withTwin = (finishOthers = false): TrackInputs => {
    const plans = base.plans.TX.map((r, i) => (finishOthers && i >= 3 && String(r[P.bom]) === bom ? Object.assign([...r], { [P.status]: "Finished" }) : r));
    return { ...base, plans: { ...base.plans, TX: [...plans.slice(0, P.lastData), twin, ...plans.slice(P.lastData)] } };
  };
  const rec = record({ date: RD, shift: "Day", stage: "Painting", part: "Tank", qty: 1, bom });
  const placed = (inp: TrackInputs) => { const out = run({ ...inp, log: [...inp.log, rec] }); return [out.logIJ[inp.log.length], out] as const; };

  it("lands on the FG of its first open order in the queue (not counted nowhere, not on the other FG)", () => {
    const [v, out] = placed(withTwin());
    expect(v[0]).toBe("✓");
    const mo = String(v[2]).replace(/ ×\d+$/, "");
    expect(ordersOf(out).find((x) => String(x.mo) === mo)?.fg).toBe(o.fg);
  });
  it("its orders of the first FG all Finished on the plan: the other FG's open order", () => {
    expect(placed(withTwin(true))[0]).toEqual(["✓", "TX", "PF01/MO/TWIN-1 ×1"]);
  });
});

describe("the queue and cancelled orders (ADR 0081: as the sheet reads them)", () => {
  const P = baseOut.PLAN.TX;
  const bomOf = new Map(base.plans.TX.slice(3).map((r) => [r[P.key], String(r[P.bom])]));

  it("a TX order's queue is its plan row; LV / MB by their plan's week, then the plan row", () => {
    const tx = ordersOf(baseOut).filter((o) => o.line === "TX");
    const row = new Map(base.plans.TX.map((r, i) => [r[P.key], i]));
    expect(tx.slice().sort((a, b) => a.rank - b.rank).map((o) => o.key)).toEqual(tx.slice().sort((a, b) => row.get(a.key)! - row.get(b.key)!).map((o) => o.key));
  });

  it("a record that names a BoM goes to that BoM's first MO in the plan with room, whatever its weekly sheet", () => {
    const tx = ordersOf(baseOut).filter((o) => o.line === "TX" && o.status !== "Completed");
    let found: { os: OrderView[]; stage: string; part: string } | undefined;
    for (const stage of ["Painting", "Welding", "Cutting"]) for (const part of ["Tank", "Top Cover", "Core", "Cable Box"]) {
      const room = (o: OrderView) => { const v = cellOf(baseOut, o.key, stage, part); return (v === "" || typeof v === "number") && Number(v) < Number(o.planned); };
      const os = [...new Set(tx.map((o) => bomOf.get(o.key)!))].map((b) => tx.filter((o) => bomOf.get(o.key) === b && room(o))).find((x) => x.length > 1);
      if (os && !found) found = { os, stage, part };
    }
    expect(found).toBeDefined();
    const { os, stage, part } = found!, first = os.slice().sort((a, b) => a.rank - b.rank)[0];
    const out = run(withLog(record({ date: RD, shift: "Day", stage, fg: first.fg, part, qty: 1, bom: bomOf.get(first.key) })));
    expect(out.logIJ[base.log.length][2]).toBe(`${String(first.mo)} ×1`);
  });

  /** The fixture with one TX plan row's quantity set to 0 (Plan orders › One order: cancelled, #400). */
  const cancel = (key: Cell): TrackInputs => {
    const inp = structuredClone(base), r = inp.plans.TX.findIndex((x) => x[P.key] === key);
    inp.plans.TX[r][P.qty] = 0;
    return inp;
  };

  it("a cancelled order (quantity 0) is no order: its row stays in the plan, nothing is placed on it", () => {
    const o = ordersOf(baseOut).find((x) => x.line === "TX" && Number(x.done) > 0)!;
    const out = run(cancel(o.key));
    expect(ordersOf(out).some((x) => x.key === o.key)).toBe(false);
    const line = out.result.plans.TX.find((l) => l.mo === o.mo)!;
    expect(line).toBeDefined();
    expect([line.qty, line.planned, line.done]).toEqual([0, "", ""]);
    const named = run({ ...cancel(o.key), log: [...base.log, record({ date: RD, shift: "Day", stage: "Painting", fg: o.fg, part: "Tank", qty: 1, mo: o.mo })] });
    expect(String(named.logIJ[base.log.length][2])).not.toContain(`${String(o.mo)} ×`);
  });

  it("a cancelled order's BoM is no BoM of its project for the MTR (ADR 0021): its lines go to the project's other MOs", () => {
    // a project (SOI) with MOs of two BoMs, the MTR lines of one BoM over what its MOs need, the other BoM's MO short
    const soiOf = (r: Cell[]) => String(r[P.soi]).trim(), rows = base.plans.TX.slice(3).filter((r) => r[P.mo] && Number(r[P.qty]) > 0);
    const bySoi = new Map<string, Cell[][]>(); for (const r of rows) bySoi.set(soiOf(r), [...(bySoi.get(soiOf(r)) ?? []), r]);
    const pair = [...bySoi.values()].filter((rs) => new Set(rs.map((r) => String(r[P.bom]))).size === 2).map((rs) => {
      const [a, b] = [...new Set(rs.map((r) => String(r[P.bom])))];
      const short = (bom: string) => rs.find((r) => String(r[P.bom]) === bom && Number(orderBy(baseOut, r[P.key]).done) < Number(r[P.qty]));
      return [a, b].map((x) => [x, short(x === a ? b : a), rs.filter((r) => String(r[P.bom]) === x)] as const);
    }).flat().find(([, other]) => !!other);
    expect(pair).toBeDefined();
    const [bom, other, own] = pair!, soi = soiOf(other!);
    const lines = ["Core Frame", "Top Cover", "Tank", "Cable Box", "Mono Box", "Arrester Bracket"].map((item) => rowOf(MTR_COLS, { date: RD, soi, msn: bom, item, qty: 500, mtrNo: "T-1" }));
    const inp = { ...structuredClone(base), mtr: [...base.mtr, ...lines] };
    const supplied = (out: TrackOutput) => Number(out.result.orders.find((o) => o.key === other![P.key])!.deliveredToDate);
    const before = supplied(run(inp));
    for (const r of own) inp.plans.TX[inp.plans.TX.findIndex((x) => x[P.key] === r[P.key])][P.qty] = 0;
    expect(supplied(run(inp))).toBeGreaterThan(before);
  });
});

describe("MTR items: pairs, spellings, accessories (ADR 0108)", () => {
  const items = mtrItemsOf([
    { item: "cable box", part: "Cable Box" },
    { item: "hv cable box", part: "Cable Box", set: "HV" },
    { item: "LV Cable Box", part: "Cable Box", set: "lv" },
    { item: "top cover support", part: "Accessory" },
  ]);
  const line = (o: Record<string, Cell>) => rowOf(MTR_COLS, { soi: "S1", msn: "B1", mtrNo: "T-1", ...o });
  const mtrOf = (rows: Cell[][]) => mtrCounted(mtrLinesOf(rows), items, { s1: ["b1"] });

  it("an HV and an LV cable box are one Cable Box: a day counts the pairs completed on it (Beda's card 15-12)", () => {
    const { lines, paired } = mtrOf([
      line({ date: RD, item: "HV-Cable Box", qty: 4 }), line({ date: RD, item: "LV- Cable Box", qty: 3 }),
      line({ date: RD + 1, item: "lv cable box", msn: "", qty: 1 }), line({ date: RD + 1, soi: "S2", item: "HV-Cable Box", qty: 2 }),
    ]); // a blank MSN on the project's only BoM pairs with its lines (RULE 3)
    expect(lines.map((l) => [l.m.date, l.m.soi, l.part, l.m.qty, l.pair])).toEqual([[RD, "S1", "Cable Box", 3, true], [RD + 1, "S1", "Cable Box", 1, true]]);
    expect(paired.reduce((t, m) => t + Number(m.qty), 0)).toBe(10); // 10 boxes on the rows: 4 pairs, 2 boxes waiting
  });
  it("a spelling (case, dashes, spaces) is the same item; an accessory and a name not mapped count on nothing", () => {
    const { lines } = mtrOf([line({ date: RD, item: "Cable  Box", qty: 2 }), line({ date: RD, item: "Top Cover Support", qty: 5 }), line({ date: RD, item: "Bolts", qty: 7 })]);
    expect(lines.map((l) => [l.part, l.m.qty, l.accessory])).toEqual([["Cable Box", 2, false], [undefined, 5, true], [undefined, 7, false]]);
  });
  it("the engine counts a pair as the plain Cable Box lines it stands for, and an HV box alone as nothing", () => {
    // a TX order short of Cable Box delivery: its project + model get k boxes as plain lines, as pairs, or as HV only
    const o = baseOut.result.orders.find((x) => x.lineLabel === "TX" && Number(x.plannedQty) > 1 && x.soi && x.status !== "Finished")!;
    const P = baseOut.PLAN.TX, bom = String(base.plans.TX.find((r) => r[P.key] === o.key)![P.bom]);
    const settings = { ...base.settings, mtrItems: [...base.settings.mtrItems, { item: "hv-cable box", part: "Cable Box", set: "HV" }, { item: "lv-cable box", part: "Cable Box", set: "LV" }] };
    const withLines = (items: [string, number][]) => run({ ...base, settings, mtr: [...base.mtr, ...items.map(([item, qty]) => rowOf(MTR_COLS, { date: RD, soi: o.soi, msn: bom, item, qty, mtrNo: "T-1" }))] });
    const cb = (out: TrackOutput) => Object.entries(mtrDetailsOf(out)!.counted).filter(([k]) => k.startsWith(String(o.soi).toLowerCase() + "|cable box|")).reduce((t, [, q]) => t + q, 0);
    const none = withLines([]), plain = withLines([["Cable Box", 2]]), pairs = withLines([["HV-Cable Box", 2], ["LV-Cable Box", 2]]), hvOnly = withLines([["HV-Cable Box", 2]]);
    expect(cb(plain)).toBe(cb(none) + 2);
    expect(pairs.result.orders).toEqual(plain.result.orders);
    expect(mtrDetailsOf(pairs)!.paired).toBe(mtrDetailsOf(none)!.paired + 2); // 4 boxes on the rows, 2 units
    expect(hvOnly.result.orders).toEqual(none.result.orders);
    expect(mtrDetailsOf(hvOnly)!.paired).toBe(mtrDetailsOf(none)!.paired + 2); // waiting for its LV box
  }, 30_000); // four full engine runs: timed out at 5 s on the CI runner
});

describe("backlog first (ADR 0049)", () => {
  const weekly = weeklyPlanLines(base.weekly);

  it("what an earlier sheet dated and the sheet in force forgot is a balance: the MO is Delayed", () => {
    // 48311: 2 CF, TN & TC dated in week 45, carried as a balance to week 48, gone from week 49 (in force), not made
    const o = ordersOf(baseOut).find((x) => moKey(x.mo) === moKey("PF01/MO/48311"))!;
    expect(o.status).toBe("Delayed");
    const inp = structuredClone(base); // the same MO with nothing dated before: never delayed (ADR 0049)
    inp.weekly = inp.weekly.filter((_, i) => moKey(weekly[i].mo) !== moKey(o.mo));
    expect(orderBy(run(inp), o.key).status).not.toBe("Delayed");
  });
});

describe("weekBacklogOf (ADR 0049)", () => {
  const sheet = weeklyPlanLines([
    [48, "MO/1", "S1", "B1", 46355, "TN", 6, ""],
    [48, "MO/1", "S1", "B1", 46356, "TN", 4, ""],
    [49, "MO/1", "S1", "B1", 46363, "TN", 5, ""],
    [48, "MO/2", "S2", "B2", 46356, "TC", 3, ""],
    [49, "MO/2", "S2", "B2", "", "BAL", 3, "3 TC BLNC FRM WEEK-48"],
  ]);
  const req = (n: number) => () => n;

  it("adds what earlier weeks dated and the order has not made, oldest first, from the last week that dated it", () => {
    expect(weekBacklogOf(sheet, 49, (mo) => (mo === "mo/1" ? 7 : 0), req(20))).toEqual([
      { week: 49, mo: "MO/1", soi: "S1", bom: "B1", component: "TN", qty: 3, from: 48, due: 46356, oldest: 48, oldestDay: 46355 },
    ]);
  });
  it("adds nothing a written balance carries, or days of the week that only re-plan it", () => {
    expect(weekBacklogOf(sheet, 49, () => 0, req(10)).map((l) => l.mo)).toEqual(["MO/1"]); // MO/2 carried by its balance
    expect(weekBacklogOf(sheet, 49, () => 7, req(10))).toEqual([]); // MO/1 needs 10: the week's 5 are the 3 owed + 2 new
  });
  it("reads a sheet's place in time from its oven days, so week 1 comes after week 52", () => {
    const year = weeklyPlanLines([
      [52, "MO/3", "S3", "B3", 46746, "CF", 4, ""], // Sat 26-12-2026
      [1, "MO/4", "S4", "B4", 46753, "CF", 2, ""], //  Sat 02-01-2027
    ]);
    expect(weekBacklogOf(year, 1, () => 0, req(10)).map((l) => [l.mo, l.qty, l.from])).toEqual([["MO/3", 4, 52]]);
    expect(weekBacklogOf(year, 52, () => 0, req(10))).toEqual([]);
  });
  it("counts a balance as dated before only in the first sheet that lists the component", () => {
    const later = weeklyPlanLines([
      [47, "MO/5", "S5", "B5", 46348, "CF", 2, ""],
      [48, "MO/5", "S5", "B5", "", "BAL", 4, "4 TN BLNC FRM WEEK-46"], // TN's first sheet: 4 from before
      [48, "MO/5", "S5", "B5", 46355, "CF", 1, ""],
      [49, "MO/5", "S5", "B5", 46362, "CF", 1, ""],
    ]);
    expect(weekBacklogOf(later, 49, () => 0, req(10)).map((l) => [l.component, l.qty])).toEqual([["TN", 4], ["CF", 3]]); // oldest due first
    // the oldest week still owed: made fills the oldest weeks first (ADR 0052: the planner plans from it)
    expect(weekBacklogOf(later, 49, () => 0, req(10)).map((l) => [l.component, l.from, l.oldest])).toEqual([["TN", 48, 48], ["CF", 48, 47]]);
    expect(weekBacklogOf(later, 49, (_mo, c) => (c === "CF" ? 2 : 0), req(10)).find((l) => l.component === "CF")).toMatchObject({ qty: 1, oldest: 48 });
  });
  it("adds nothing for an order the plan does not know, or made to the end", () => {
    expect(weekBacklogOf(sheet, 49, () => 0, () => null)).toEqual([]);
    expect(weekBacklogOf(sheet, 49, () => 10, req(10))).toEqual([]);
  });
});

describe("what the report tabs show", () => {
  it("ADR 0020 (D149): no 'FOR REVIEW' table on the MTR or Delayed MOs tab (the engine still marks the rows 'not placed')", () => {
    const titles = [...baseOut.mtr.rows, ...baseOut.dl.rows].filter((r) => r[0] === "S").map((r) => String(r[1]));
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.filter((t) => /FOR REVIEW/i.test(t))).toEqual([]);
    expect(baseOut.result.logChecks.some((c) => /not placed/.test(c.placed))).toBe(true);
  });

  it("#792: the MTR tab's Gap card is the WEEK PLAN vs SUPPLIED table's Total gap", () => {
    const rows = baseOut.mtr.rows, k1 = rows.findIndex((r) => r[0] === "K1" && r.some((c) => /^Gap · W\d+$/.test(String(c))));
    const col = rows[k1].findIndex((c) => /^Gap · W/.test(String(c))), total = rows.find((r) => r[0] === "Z" && r[1] === "Total")!;
    expect(rows[k1 + 1][0]).toBe("K2");
    expect(rows[k1 + 1][col]).toBe(total[8]);
    expect(rows[k1][col]).toBe("Gap · W" + /WEEK (\d+) PLAN/.exec(String(rows.find((r) => r[0] === "S" && /PLAN vs SUPPLIED/.test(String(r[1])))![1]))![1]);
  });

  it("ADR 0104: the Daily Report's USS Bending is its Cutting figure; the engine keeps the USS bending as recorded", () => {
    const body = baseOut.dr.body, at = body.findIndex((r) => r[0] === "S" && /LV PANELS {2}· {2}DEPARTMENTS/.test(String(r[1])));
    const row = (stage: string) => body.slice(at).find((r) => r[1] === stage)!.slice(2, 4).map((c) => shownText(c));
    expect(row("Bending")).toEqual(row("Cutting"));
    expect(row("Bending").some((v) => Number(v) > 0)).toBe(true);
    const uss = ordersOf(baseOut).filter((o) => o.line === "USS");
    expect(uss.some((o) => cellOf(baseOut, o.key, "Bending", "ENCLOSURE") !== cellOf(baseOut, o.key, "Cutting", "ENCLOSURE"))).toBe(true);
  });

  it("ADR 0151: from 29-12 on the USS Bending is its bending papers'", () => {
    expect([serialOf(LV_BENDS_ALONE_FROM)! - 1, serialOf(LV_BENDS_ALONE_FROM)!].map((d) => ["USS", "PSS", "TX"].map((l) => reportStageOf(l, "Bending", d)))).toEqual([["Cutting", "Bending", "Cutting"], ["Bending", "Bending", "Cutting"]]);
    // the owner's case: 15 USS cut and 5 PSS bent on a day, no USS bending paper
    const from = serialOf(LV_BENDS_ALONE_FROM)!, row = (rd: number, stage: string, fg: string, mo: string, qty: number) => [rd, "Day", stage, "", fg, "ENCLOSURE", qty, "", "", mo, ""];
    const read = (rd: number) => ENG.computeAll({ ...base, rd, shift: "", log: [...base.log, row(rd, "Cutting", "FG-SUSA-8567020", "SF01/MO/16452", 15), row(rd, "Bending", "FG-LIB-PSC-AQ-AF-001", "SF01/MO/21442", 5)] })
      .result.production.depts.filter((d) => d.group === "LV" && d.component === "ENCLOSURE" && /^(Cutting|Bending)$/.test(d.dept)).map((d) => [d.dept, d.units]);
    expect([read(from - 1), read(from)]).toEqual([[["Cutting", 15], ["Bending", 20]], [["Cutting", 15], ["Bending", 5]]]);
  });
});

describe("pieces done per stage", () => {
  it("ADR 0018 (D148): on a transformer, bending is the cutting figure", () => {
    for (const o of ordersOf(baseOut).filter((x) => x.line === "TX").slice(0, 30)) {
      for (const part of ["Top Cover", "Tank", "Cable Box"]) {
        const cut = cellOf(baseOut, o.key, "Cutting", part), bent = cellOf(baseOut, o.key, "Bending", part);
        if (typeof cut === "number" && typeof bent === "number") expect(bent).toBe(cut);
      }
    }
  });

  it("ADR 0019 (D131): a painted TX tank has its fins welded", () => {
    for (const o of ordersOf(baseOut).filter((x) => x.line === "TX")) {
      const tank = cellOf(baseOut, o.key, "Painting", "Tank"), fins = cellOf(baseOut, o.key, "Welding", "Fins");
      if (typeof tank === "number" && typeof fins === "number") expect(fins).toBeGreaterThanOrEqual(Math.min(tank, Number(o.planned)));
    }
  });

  it("ADR 0025 (D136): a later stage done means the earlier stages of that part are done (pieces never fall back along the route)", () => {
    for (const o of ordersOf(baseOut).filter((x) => x.line === "TX")) {
      for (const part of ["Top Cover", "Tank", "Cable Box"]) {
        const w = cellOf(baseOut, o.key, "Welding", part), p = cellOf(baseOut, o.key, "Painting", part);
        if (typeof w === "number" && typeof p === "number") expect(w).toBeGreaterThanOrEqual(p);
      }
    }
  });

  it("ADR 0019 + 0025 (D131 + D136): a component ends at its finishing stage: Core Frame and Fins at Welding, the rest at Painting", () => {
    expect([txFinish("Core"), txFinish("Fins"), txFinish("Tank"), txFinish("Mono Frame")]).toEqual(["Welding", "Welding", "Painting", ""]);
  });
});

describe("a unit is made of its key parts (ADR 0015)", () => {
  const PMAP = partsMapLines(base.pmap), N = 2;
  const same = (a: Cell | undefined, b: string) => eq(a ?? "", b); // the engine's own text compare
  type Part = { n: number; pcs: number };
  /** The Parts Map of a model's component: its key parts (column 'Key part' = Yes) and its secondary parts. */
  function partsOf(model: string, comp: string) {
    const rows = PMAP.filter((r) => same(r.model, model) && same(r.component, comp) && isNum(r.partNo));
    const part = (r: (typeof rows)[number]): Part => ({ n: Number(r.partNo), pcs: isNum(r.pcs) && r.pcs > 0 ? r.pcs : 1 });
    return { key: rows.filter((r) => same(r.key, "Yes")).map(part), sec: rows.filter((r) => !same(r.key, "Yes")).map(part) };
  }
  const bomOf = new Map(base.plans.TX.slice(3).map((r) => [moKey(r[baseOut.PLAN.TX.mo]), String(r[baseOut.PLAN.TX.bom]).trim()]));
  /** The model whose Parts Map a paper of the order reads: a TX MO's BoM; USS panels and meter boxes have one map per line. */
  const modelOf = (o: OrderView) => (o.line === "TX" ? bomOf.get(moKey(o.mo)) ?? "" : String(o.line));
  /** An open MO + component + stage with room for N more units, its model's map having key and secondary parts, no paper by
   *  Parts # on it yet (loose pieces would add to ours) and no later stage holding its figure up (ADR 0025's floors). */
  function openPart(label: string) {
    for (const o of ordersOf(baseOut).filter((x) => x.line === label && x.status !== "Completed")) {
      for (const comp of new Set(PMAP.filter((r) => same(r.model, modelOf(o))).map((r) => String(r.component)))) {
        const map = partsOf(modelOf(o), comp);
        if (!map.key.length || !map.sec.length) continue;
        for (const stage of ["Cutting", "Welding", "Painting"]) {
          const v = cellOf(baseOut, o.key, stage, comp);
          if (typeof v !== "number" || Number(o.planned) - v < N) continue;
          const later = STAGES.slice(STAGES.indexOf(stage) + 1).filter((s) => !(o.line === "TX" && s === "Bending")) // TX bending = cutting (D148)
            .map((s) => cellOf(baseOut, o.key, s, comp)).filter((w): w is number => typeof w === "number");
          if (later.some((w) => w !== 0 && w >= v)) continue;
          const papers = base.log.some((r) => moKey(r[LOG_COLS.mo]) === moKey(o.mo) && same(r[LOG_COLS.part], comp) && String(r[LOG_COLS.partsNo] ?? "") !== "");
          if (!papers) return { o, comp, stage, v, map };
        }
      }
    }
    return undefined;
  }
  /** Units the MO gains at the stage when these parts' pieces (pieces per unit x N each) are recorded on it by Parts #. */
  function unitsFrom(at: NonNullable<ReturnType<typeof openPart>>, parts: Part[], inp: TrackInputs = base) {
    const { o, comp, stage, v } = at;
    const recs = parts.map((p) => record({ date: RD, shift: "Day", stage, fg: o.fg, part: comp, qty: p.pcs * N, partsNo: p.n, mo: o.mo }));
    const out = run({ ...inp, log: [...inp.log, ...recs] });
    for (let k = 0; k < recs.length; k++) expect(out.result.logChecks[inp.log.length + k].check).toBe("✓"); // read against the map, not 'no parts map'
    return Number(cellOf(out, o.key, stage, comp)) - v;
  }
  /** The fixture with no part of the model's component flagged key (this test changes the Parts Map, not the Log). */
  function noKeyFlags(model: string, comp: string): TrackInputs {
    const inp = structuredClone(base);
    for (const r of inp.pmap) if (same(r[PMAP_COLS.model], model) && same(r[PMAP_COLS.component], comp)) r[PMAP_COLS.key] = "No";
    return inp;
  }

  // TR: every TX model's Parts Map has the flags. LV: the USS panels' map (model 'USS') has them. MB: the meter boxes'
  // map (model 'MB') has them.
  for (const label of ["TX", "USS", "MB"]) {
    it(`ADR 0015 (D098 + D200): a component is a whole unit when its key parts are done; a secondary part never holds a unit back (${label})`, () => {
      const at = openPart(label);
      expect(at, `an open ${label} MO with key and secondary parts`).toBeDefined();
      if (!at) return;
      expect(unitsFrom(at, at.map.key)).toBe(N); // the key parts alone: N whole units, the secondary parts still missing
      expect(unitsFrom(at, at.map.sec)).toBe(0); // the secondary parts alone: pieces only
      if (at.map.key.length > 1) expect(unitsFrom(at, at.map.key.slice(1))).toBe(0); // one key part missing: no unit
    }, 30_000); // three full engine runs: ~6 s on CI

    it(`ADR 0015 (D098): when a model + component has no key part flagged, every part counts (${label})`, () => {
      const at = openPart(label);
      expect(at, `an open ${label} MO with key and secondary parts`).toBeDefined();
      if (!at) return;
      const inp = noKeyFlags(modelOf(at.o), at.comp);
      expect(unitsFrom(at, at.map.key, inp)).toBe(0); // the parts flagged key before are no longer enough
      expect(unitsFrom(at, [...at.map.key, ...at.map.sec], inp)).toBe(N);
    }, 30_000); // two full engine runs
  }

  /** The Parts window's pieces done per part # of an MO + component at Cutting (orderPartsOf: what Trace and Free nesting read). */
  function cutParts(out: TrackOutput, key: Cell, comp: string): Map<number, number> {
    const st = orderPartsOf(out).find((x) => x.key === String(key))?.components.find((c) => same(c.component, comp))?.stages.find((x) => x.stage === "Cutting");
    return new Map((st?.parts ?? []).filter((p) => p.no !== null).map((p) => [p.no as number, p.done]));
  }
  /** An open MO + component with room for N more units at Cutting, its welding by record (nothing later holds it up), so a
   *  welding paper N units past the cutting closes them. Its Cutting lists its parts once some paper of the line records
   *  that component's cutting by Parts # (the fixture's meter boxes have none: one piece on another MO turns it on). */
  function closable(label: string) {
    for (const o of ordersOf(baseOut).filter((x) => x.line === label && x.status !== "Completed")) {
      for (const comp of new Set(PMAP.filter((r) => same(r.model, modelOf(o))).map((r) => String(r.component)))) {
        const map = partsOf(modelOf(o), comp), v = cellOf(baseOut, o.key, "Cutting", comp), w = cellOf(baseOut, o.key, "Welding", comp);
        if (!map.key.length || !map.sec.length || typeof v !== "number" || typeof w !== "number" || Number(o.planned) - v <= N) continue;
        const after = ["Painting", "Delivery"].map((s) => cellOf(baseOut, o.key, s, comp)).filter((x): x is number => typeof x === "number");
        if (after.some((x) => x !== 0 && x >= w)) continue;
        const other = ordersOf(baseOut).find((x) => x.line === label && x.key !== o.key);
        const seed = map.sec.every((p) => cutParts(baseOut, o.key, comp).has(p.n)) || !other ? []
          : [record({ date: RD, shift: "Day", stage: "Cutting", fg: other.fg, part: comp, qty: 1, partsNo: map.sec[0].n, mo: other.mo })];
        return { o, comp, v, w, map, seed };
      }
    }
    return undefined;
  }
  for (const label of ["TX", "USS", "MB"]) {
    it(`ADR 0106 (#797): units welding closed are cut with all their parts, the parts not key too; their late cutting paper adds nothing (${label})`, () => {
      const at = closable(label);
      expect(at, `an open ${label} MO with key and secondary parts, room at cutting and welding by record`).toBeDefined();
      if (!at) return;
      const { o, comp, v, w, map, seed } = at, closed = v + N;
      // welding ahead of the cutting papers: N units past what was cut
      const weld = record({ date: RD, shift: "Day", stage: "Welding", fg: o.fg, part: comp, qty: closed - w, mo: o.mo });
      const welded = run(withLog(...seed, weld));
      expect([cellOf(welded, o.key, "Welding", comp), cellOf(welded, o.key, "Cutting", comp)]).toEqual([closed, closed]); // ADR 0025
      const before = cutParts(seed.length ? run(withLog(...seed)) : baseOut, o.key, comp), after = cutParts(welded, o.key, comp);
      for (const p of map.sec) expect([p.n, after.get(p.n)]).toEqual([p.n, Math.max(before.get(p.n)!, closed * p.pcs)]);
      expect(map.sec.some((p) => before.get(p.n)! < closed * p.pcs)).toBe(true); // the rule moved them
      // the cutting papers of those units come later, every part: nothing on top, units or pieces
      const late = [...map.key, ...map.sec].map((p) => record({ date: RD, shift: "Night", stage: "Cutting", fg: o.fg, part: comp, qty: p.pcs * N, partsNo: p.n, mo: o.mo }));
      const both = run(withLog(...seed, weld, ...late));
      expect(cellOf(both, o.key, "Cutting", comp)).toBe(closed);
      expect([...cutParts(both, o.key, comp)]).toEqual([...after]);
    }, 30_000); // two to four full engine runs
  }

  it("ADR 0050: pieces of one part recorded with and without the MO make one unit (the no-MO paper fills the MO's unit)", () => {
    const at = openPart("TX");
    expect(at).toBeDefined();
    if (!at) return;
    const { o, comp, stage, v, map } = at, bom = modelOf(o), half = Math.ceil(map.key.length / 2);
    const recs = map.key.map((p, k) => record({ date: RD, shift: "Day", stage, fg: o.fg, part: comp, qty: p.pcs * N, partsNo: p.n, ...(k < half ? { mo: o.mo } : { bom }) }));
    const out = run({ ...base, log: [...base.log, ...recs] });
    expect(Number(cellOf(out, o.key, stage, comp)) - v).toBe(N);
    // before the rule the two halves stayed apart: no unit (the same papers all with the MO make N)
    expect(out.result.logChecks[base.log.length].placed).not.toMatch(/unit not complete yet/);
  }, 30_000);

  it("ADR 0100: a Part group's pieces count on its single parts by their pieces per unit, so old papers keep their units", () => {
    const at = openPart("TX");
    expect(at).toBeDefined();
    if (!at) return;
    const { o, comp, stage, v, map } = at, model = modelOf(o), [g] = map.key, p = g.pcs;
    // the old pooled line g (2p a unit) split into two single parts 901 + 902 (p each); g stays as their group
    const split = structuredClone(base), rows = split.pmap.filter((r) => same(r[PMAP_COLS.model], model) && same(r[PMAP_COLS.component], comp));
    const pooled = rows.find((r) => r[PMAP_COLS.partNo] === g.n)!;
    pooled[PMAP_COLS.pcs] = 2 * p; pooled[PMAP_COLS.group] = "901, 902";
    for (const n of [901, 902]) { const r = [...pooled]; r[PMAP_COLS.partNo] = n; r[PMAP_COLS.pcs] = p; r[PMAP_COLS.group] = ""; r[PMAP_COLS.key] = "Yes"; split.pmap.push(r); }
    const pooledMap = structuredClone(base); // the same map before the split: the pooled line at 2p a unit
    for (const r of pooledMap.pmap) if (same(r[PMAP_COLS.model], model) && same(r[PMAP_COLS.component], comp) && r[PMAP_COLS.partNo] === g.n) r[PMAP_COLS.pcs] = 2 * p;
    const others = map.key.slice(1).map((k) => record({ date: RD, shift: "Day", stage, fg: o.fg, part: comp, qty: k.pcs * N, partsNo: k.n, mo: o.mo }));
    const rec = (qty: number, partsNo: number) => record({ date: RD, shift: "Day", stage, fg: o.fg, part: comp, qty, partsNo, mo: o.mo });
    const units = (inp: TrackInputs, recs: Cell[][]) => {
      const out = run({ ...inp, log: [...inp.log, ...others, ...recs] });
      for (let k = 0; k < recs.length; k++) expect(out.result.logChecks[inp.log.length + others.length + k].check).toBe("✓");
      return Number(cellOf(out, o.key, stage, comp)) - v;
    };
    expect(units(pooledMap, [rec(2 * p * N, g.n)])).toBe(N); // before the split
    expect(units(split, [rec(2 * p * N, g.n)])).toBe(N); // the same papers after it: the same units
    expect(units(split, [rec(2 * p * N - 1, g.n)])).toBe(N - 1); // a piece short: no unit more, none lost
    expect(units(split, [rec(2 * p, g.n), rec(p * (N - 1), 901), rec(p * (N - 1), 902)])).toBe(N); // old + new papers make one unit
    expect(units(split, [rec(p * N, 901)])).toBe(0); // one single part alone makes no unit: the group is no part of it
  }, 60_000); // five full engine runs

  // line n/a: the PSS panels have no Parts Map rows in the fixture, so a PSS paper by Parts # reads 'no parts map' and makes
  // no unit; ADR 0015 says LV follows the rule once its Parts Map has the flags.
  it("ADR 0015: the fixture's Parts Map has no PSS rows (PSS waits for its map)", () => {
    expect(PMAP.some((r) => same(r.line, "PSS"))).toBe(false);
  });
});

describe("three lines (ADR 0026)", () => {
  const LINES = ["TX", "LV", "MB"] as const; // the engine's plans; the screens call TX 'TR'
  it("ADR 0026: three lines: the engine keeps three plans TX, LV, MB; every order is on one, in its own plan only, with figures per line", () => {
    const orders = ordersOf(baseOut);
    expect(new Set(orders.map((o) => o.line))).toEqual(new Set(["TX", "USS", "PSS", "MB"])); // LV = the USS and PSS panels
    for (const line of LINES) {
      const own = orders.filter((o) => lineGrp(o.line) === line);
      expect(own.length).toBeGreaterThan(0);
      for (const o of own) for (const other of LINES) expect(planRow[other].has(o.key)).toBe(other === line); // its own plan's grid only
      const planMOs = baseOut.result.plans[line].map((x) => { expect(x.line).toBe(line); return moKey(x.mo); });
      expect(new Set(planMOs)).toEqual(new Set(own.map((o) => moKey(o.mo)))); // the Plan Tracker's lines = the line's orders
      const dash = baseOut.result.dashboard;
      expect(dash.day.lines[line].nMO).toBe(own.length);
      expect(dash.day.lines[line].req).toBe(own.reduce((t, o) => t + Number(o.planned || 0), 0));
      expect(dash.day.stages[line].line).toBe(line);
      expect(dash.day.heat[line].length).toBeGreaterThan(0);
      expect(line in dash.today.target).toBe(true);
      for (const month of Object.values(dash.months)) expect(month.lines[line]).toBeDefined();
    }
  });
});

describe("done, remaining, achievement, status", () => {
  it("ADR 0017 (D115 + D221): an MO's achievement is between 0 and 1, 1 when completed, and Remaining = Planned - Done", () => {
    for (const o of ordersOf(baseOut)) {
      if (o.achievement !== "") {
        expect(Number(o.achievement)).toBeGreaterThanOrEqual(0);
        expect(Number(o.achievement)).toBeLessThanOrEqual(1);
      }
      expect(o.remaining).toBe(Math.max(0, Number(o.planned) - Number(o.done)));
      if (o.line === "TX" && o.status === "Completed" && Number(o.done) >= Number(o.planned)) expect(o.achievement).toBe(1);
    }
  });

  it("ADR 0049 (D118): an LV / MB order is due at the end of its plan month", () => {
    for (const o of ordersOf(baseOut).filter((x) => x.line !== "TX" && typeof x.planMonth === "string" && /^[A-Z][a-z]{2}-\d{4}$/.test(String(x.planMonth)))) {
      expect(o.due).toBe(eomonth(monthValue(o.planMonth)!));
    }
  });

  it("ADR 0049 (D122): a TX MO that is in no weekly sheet is never delayed", () => {
    const late = ordersOf(baseOut).find((o) => o.line === "TX" && o.status === "Delayed")!;
    const inp = structuredClone(base), weekly = weeklyPlanLines(inp.weekly);
    inp.weekly = inp.weekly.filter((_, i) => moKey(weekly[i].mo) !== moKey(late.mo));
    expect(orderBy(run(inp), late.key).status).not.toBe("Delayed");
  });
});

describe("status, the day's output and attendance", () => {
  it("ADR 0024 (D139): a TX MO is Finished when every applicable status cell is full, Not Started when no stage has anything, else In Progress", () => {
    const P = baseOut.PLAN.TX, rows = base.plans.TX, seen = new Set<Cell>();
    baseOut.plans.TX.status.forEach((st, i) => {
      const qty = rows[i + 3][P.qty], g = baseOut.plans.TX.grid[i];
      if (!isNum(qty)) return;
      const status = P.statusCells!.map((ci) => g[ci - P.doneFrom]).filter((v) => v !== "-" && v !== "OSP"); // '-' / OSP: not applicable
      const full = status.every((v) => typeof v === "number" && v >= qty), started = g.some((v) => typeof v === "number" && v > 0);
      seen.add(st[0]);
      expect(st[0]).toBe(full ? "Finished" : started ? "In Progress" : "Not Started");
    });
    expect(seen).toEqual(new Set(["Finished", "In Progress", "Not Started"]));
  });

  it("ADR 0016 (D141, RULE 4): units made on a day come from that day's records only; MTR supply raises units Done, not Made", () => {
    const before = base.mtr.filter((r) => typeof r[MTR_COLS.date] === "number" && (r[MTR_COLS.date] as number) < RD)
      .sort((a, b) => (b[MTR_COLS.date] as number) - (a[MTR_COLS.date] as number)).slice(0, 30);
    const moved = before.map((r) => { const x = [...r]; x[MTR_COLS.date] = RD; return x; });
    const tx = (out: TrackOutput) => out.dash.raw.lines[0];
    const out = run({ ...base, mtr: [...base.mtr, ...moved] }); // run() clones
    expect(tx(out).sup).toBeGreaterThan(tx(baseOut).sup);
    expect(tx(out).dn).toBeGreaterThan(tx(baseOut).dn); // dn = units done, done = Completed MOs
    expect(tx(out).mk).toBe(tx(baseOut).mk);
  });

  it("ADR 0042 (D127): an attendance row carried from an earlier day counts as carried only while its slot has no real row", () => {
    const carried = (out: TrackOutput) => (out.gaps.raw as { rules: Record<string, number[]> }).rules.D127[0];
    const row = (dept: string, shift: string) => rowOf(ATT_COLS, { date: RD, shift, dept, present: 4, note: "carried from 01-12-2026" });
    const real = base.att.find((r) => r[ATT_COLS.date] === RD && !/carried/.test(String(r[ATT_COLS.note])))!;
    expect(carried(run({ ...base, att: [...base.att, row("Carried Dept", "Day")] }))).toBe(carried(baseOut) + 1);
    expect(carried(run({ ...base, att: [...base.att, row(String(real[ATT_COLS.dept]), String(real[ATT_COLS.shift]))] }))).toBe(carried(baseOut));
  });
});

describe("MTR supply (ADR 0021)", () => {
  it("ADR 0021 (RULE 3): an MSN one character away from exactly one BoM of the project is read as that BoM", () => {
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

  it("weekly sheet: a balance remark names its components and week ('13 CF & 32 TN BLNCE FRM WEEK-47')", () => {
    expect(balParse("13 CF & 32 TN BLNCE FRM WEEK-47", 5)).toEqual({ comp: { CF: 13, TN: 32 }, from: "W47" });
    expect(balParse("BALANCE", 4)).toEqual({ comp: { CF: 4, TC: 4, TN: 4, CB: 4 }, from: "" });
    expect(balParse("urgent", 4)).toBeNull();
  });
});

describe("ADR 0055: a count on the floor replaces what came before it", () => {
  const mo = "SF01/MO/16637", key = "LV-5", part = "M. D.", stage = "Painting";
  const count = (f: Partial<Record<keyof typeof COUNT_COLS, Cell>>) => rowOf(COUNT_COLS, { line: "MB", stage, part, ...f });
  const withCount = (inp: TrackInputs, ...rows: Cell[][]): TrackInputs => ({ ...inp, count: rows });
  const dmb = ["SF01/MO/16637", "SF01/MO/16639", "SF01/MO/16640", "SF01/MO/16643", "SF01/MO/16645"];
  /** The whole DMB FG counted at the stage (its papers name no MO), 16637 at 100. */
  const allDmb = (asOf: number) => dmb.map((m) => count({ asOf, mo: m, qty: m === mo ? 100 : 0 }));
  /** The papers of the report day on the counted stage (the ones the count does not hold): FG-only papers, which go to
   *  the oldest MO of the FG with room, 16637. */
  const onRD = base.log.filter((r) => r[LOG_COLS.date] === RD && r[LOG_COLS.fg] === "FG-LV-B-DMB-000002" && r[LOG_COLS.stage] === stage && r[LOG_COLS.part] === part)
    .reduce((t, r) => t + Number(r[LOG_COLS.qty]), 0);

  it("from the next day on, the figure is the count plus the papers after it", () => {
    const out = run(withCount(base, ...allDmb(RD - 1)));
    expect(onRD).toBeGreaterThan(0);
    expect(cellOf(out, key, stage, part)).toBe(100 + onRD);
    expect(cellOf(out, key, stage, part)).not.toBe(cellOf(baseOut, key, stage, part));
  });
  it("a paper on or before the count's day stays in the Log and is not added again", () => {
    const out = run(withCount(withLog(record({ date: RD - 2, shift: "Day", stage, fg: "FG-LV-B-DMB-000002", part, qty: 7, mo })), ...allDmb(RD - 1)));
    expect(out.logIJ[base.log.length][0]).toBe("✓ · in the count of 07-Dec");
    expect(out.logIJ[base.log.length][2]).toBe("in the count of 07-Dec · not added again");
    expect(cellOf(out, key, stage, part)).toBe(100 + onRD);
  });
  it("a report day up to the count's own day reads as before", () => {
    const out = run(withCount(base, ...allDmb(RD)));
    expect(cellOf(out, key, stage, part)).toBe(cellOf(baseOut, key, stage, part));
    expect(out.result.orders).toEqual(baseOut.result.orders);
  });
  it("a paper with no MO on or before the count's day is in the count once an MO of its FG is counted there", () => {
    const fg = "FG-LV-B-DMB-000002", paper = (date: number) => record({ date, shift: "Day", stage, fg, part, qty: 7 });
    const one = run(withCount(withLog(paper(RD - 2)), count({ asOf: RD - 1, mo, qty: 100 })));
    expect(one.logIJ[base.log.length][0]).toBe("✓ · in the count of 07-Dec");
    expect(cellOf(one, key, stage, part)).toBe(100 + onRD);
    const other = run(withCount(withLog(record({ date: RD - 2, shift: "Day", stage, fg, part: "BODY", qty: 7 })), count({ asOf: RD - 1, mo, qty: 100 })));
    expect(other.logIJ[base.log.length][0]).toBe("✓");
  });
  it("the papers after a count still fill the FG's other MOs as before", () => {
    const fg = "FG-LV-B-DMB-000002", big = record({ date: RD, shift: "Day", stage, fg, part, qty: 5000 });
    const out = run(withCount(withLog(big), count({ asOf: RD - 1, mo, qty: 100 })));
    expect(out.logIJ[base.log.length][0]).toMatch(/^✓$/);
    expect(cellOf(out, key, stage, part)).toBe(2000);
  });
  it("a transformer is not counted (its Cutting and Bending are one figure)", () => {
    const txMo = String(base.plans.TX[3][PLAN.TX.mo]);
    expect(txMo).toMatch(/MO/);
    const out = run(withCount(base, rowOf(COUNT_COLS, { asOf: RD - 1, line: "TR", mo: txMo, stage: "Cutting", part: "Core", qty: 0 })));
    expect(out.result.orders).toEqual(baseOut.result.orders);
  });
});

describe("ADR 0074: a meter box's door glass holders are cut, bent and painted, never welded", () => {
  const mo = "SF01/MO/16637", key = "LV-5", fg = "FG-LV-B-DMB-000002";
  const bendCol = planCol.get(`${key}|Bending|Glass`)!;
  /** The MB plan with the '-' the old rule wrote into the Glass Bending cell cleared (the migration of #574 does it). */
  const cleared = (inp: TrackInputs): TrackInputs => ({
    ...inp, plans: { ...inp.plans, MB: inp.plans.MB.map((r) => (r[bendCol] === "-" ? r.map((c, j) => (j === bendCol ? "" : c)) : r)) },
  });
  const glassBent = (qty: number) => record({ date: RD, shift: "Day", stage: "Bending", fg, part: "Glass", qty, mo });
  const clearedOut = run(cleared(base));

  it("a plan cell the old rule marked '-' still reads not applicable; cleared, the stage is the MO's", () => {
    expect(bendCol).toBe(42); // the column the migration of #574 clears
    expect(cellOf(baseOut, key, "Bending", "Glass")).toBe("-");
    expect(typeof cellOf(clearedOut, key, "Bending", "Glass")).toBe("number");
  });
  it("a Glass Bending paper counts in boxes (2 pieces a box) on its MO; Glass Welding stays not applicable", () => {
    const before = cellOf(clearedOut, key, "Bending", "Glass") as number, out = run(cleared(withLog(glassBent(100))));
    expect(out.logIJ[base.log.length][0]).toBe("✓");
    expect(cellOf(out, key, "Bending", "Glass")).toBe(before + 50);
    expect(cellOf(out, key, "Welding", "Glass")).toBe("-");
  });
  it("a count of Glass Bending replaces its opening, the papers after it added in boxes", () => {
    const out = run({ ...cleared(withLog(glassBent(100))), count: [rowOf(COUNT_COLS, { asOf: RD - 1, line: "MB", mo, stage: "Bending", part: "Glass", qty: 1000 })] });
    expect(cellOf(out, key, "Bending", "Glass")).toBe(1000 + 50); // over the glass painted (893): a later stage lifts an earlier one (ADR 0025)
  });
});

describe("#628 phase 3: the Daily Report's Total achievement is weighted by the planned quantity, as each line's", () => {
  it("Total = Σ(line achievement × line planned) ÷ Σ planned, not done ÷ planned", () => {
    const rows = baseOut.dr.summary as (number | "")[][];
    const lines = rows.slice(0, 4), total = rows[4];
    const planned = lines.reduce((s, r) => s + (r[4] as number), 0);
    const weighted = lines.reduce((s, r) => s + (r[6] === "" ? 0 : (r[6] as number) * (r[4] as number)), 0) / planned;
    expect(total[6] as number).toBeCloseTo(weighted, 6);
    expect(total[6] as number).toBeGreaterThan((total[5] as number) / planned);
  });
});

describe("ADR 0088: one due day per order (dueDay), read by Delayed, at risk and Capacity", () => {
  it("TX = its weekly sheet's due (none outside one), LV / MB = the plan month's end; an order at risk is judged on it", () => {
    for (const o of baseOut.result.orders) {
      if (o.tab === "TX") expect(o.dueDay === null || isNum(o.dueDay), String(o.mo)).toBe(true);
      else expect(o.dueDay, String(o.mo)).toBe(isNum(o.dueDate) ? o.dueDate : null);
      if (o.atRisk) expect(o.dueDay, String(o.mo)).toBe(o.dueDate);
    }
    expect(baseOut.result.orders.some((o) => o.tab === "TX" && o.dueDay === null)).toBe(true);
  });
});

describe("ADR 0062: an open order due within three working days and projected after it is at risk", () => {
  const os = baseOut.result.orders;
  it("judges only open orders: a completed or finished order has no projected finish and is never at risk", () => {
    for (const o of os) if (o.status === "Completed" || o.planStatus === "Finished") { expect(o.atRisk, String(o.mo)).toBe(false); }
    for (const o of os) if (o.status === "Completed") expect(o.projectedFinish, String(o.mo)).toBe("");
  });
  it("an order at risk is In Progress, due from the report day to three working days on, and projected after its due day", () => {
    const risky = os.filter((o) => o.atRisk);
    expect(risky.length).toBeGreaterThan(0); // the fixture's 08-12 has TX orders due this week behind the line's queue
    for (const o of risky) {
      expect(o.status).toBe("In Progress");
      expect(isNum(o.dueDate) && isNum(o.projectedFinish)).toBe(true);
      expect(o.dueDate as number).toBeGreaterThanOrEqual(RD);
      expect(o.dueDate as number).toBeLessThanOrEqual(RD + 3 + 2); // three working days: a weekend day or two between
      expect(o.projectedFinish as number).toBeGreaterThan(o.dueDate as number);
    }
  });
  it("no target a day for the line: nothing on it is judged", () => {
    const noTarget = structuredClone(base);
    noTarget.settings = { ...base.settings, targets: base.settings.targets.map((t) => ({ ...t, target: "" })) };
    const out = run(noTarget).result.orders;
    expect(out.some((o) => o.atRisk)).toBe(false);
  });
});

describe("ADR 0123 (#1011): dated targets", () => {
  const depts = (inp: TrackInputs) => run(inp).result.production.depts.filter((c) => c.group === "TX" && c.stage === "Welding");
  const tx = base.settings.targets.find((t) => t.line === "TX")!.target as number;
  it("a component's own target at a stage judges its cell; the rest keep the line's", () => {
    const inp = structuredClone(base);
    inp.settings = { ...base.settings, targets: [...base.settings.targets, { line: "TX", stage: "Welding", component: "Tank", target: tx + 7 }] };
    const cells = depts(inp);
    expect(cells.find((c) => c.component === "Tank")!.target).toBe(tx + 7);
    expect(cells.find((c) => c.component === "Core")!.target).toBe(tx);
  });
  it("a target dated after the report day does not judge it; one ended before it neither", () => {
    const day = isoDay(RD), inp = structuredClone(base);
    inp.settings = { ...base.settings, targets: [...base.settings.targets, { line: "TX", target: tx + 9, from: "2099-01-01" }, { line: "TX", stage: "Welding", target: 1, to: "2000-01-01" }] };
    expect(depts(inp).every((c) => c.target === tx)).toBe(true);
    inp.settings = { ...base.settings, targets: [...base.settings.targets, { line: "TX", target: tx + 9, from: day }] };
    expect(depts(inp).every((c) => c.target === tx + 9)).toBe(true);
  });
});

describe("#871 the Parts window: a TR component not made here is no part of the unit", () => {
  it("Mono Frame / Drain Valve are information lines (outside), never a stage of the window", () => {
    const tx = orderPartsOf(baseOut).filter((b) => b.line === "TX");
    const outsideOf = new Set(["mono frame", "drain valve"]);
    expect(tx.some((b) => b.outside.length > 0)).toBe(true);
    for (const b of tx) {
      expect(b.components.some((c) => outsideOf.has(c.component.toLowerCase()))).toBe(false);
      for (const x of b.outside) expect(txFinish(x.component)).toBe("");
    }
    // MB / LV keep every component (their routes finish at Painting)
    expect(orderPartsOf(baseOut).filter((b) => b.line !== "TX").every((b) => b.outside.length === 0)).toBe(true);
  });
});

describe("ADR 0135: a TX unit waits for its core frame's blasting from a day", () => {
  // every unit of the fixture's day is blasted: its core frame blasting papers are left out, so some units wait
  const log = base.log.filter((r) => !(/^shot/i.test(String(r[LOG_COLS.stage])) && String(r[LOG_COLS.part]) === "Core"));
  /** That Log with the wait marked from a day on the core frame's Shot Blasting step, and more Log rows. */
  const from = (day: string, more: Cell[][] = []) => run({
    ...base, log: [...log, ...more],
    settings: { ...base.settings, routing: DEFAULT_ROUTING.map((s) => (s.line === "TX" && s.component === "Core" && /^shot/i.test(s.stage) ? { ...s, closesFrom: day } : s)) } as TrackInputs["settings"],
  });
  const doneOf = (out: TrackOutput) => new Map(out.result.orders.map((o) => [String(o.key), Number(o.done)]));
  const was = doneOf(run({ ...base, log, settings: { ...base.settings, routing: DEFAULT_ROUTING } as TrackInputs["settings"] }));
  const held = () => { const now = doneOf(from(isoDay(RD))); return [...was].filter(([k, n]) => now.get(k)! < n).map(([key, before]) => ({ key, before, now: now.get(key)! })); };

  it("a run of a day before the start does not move", () => {
    expect(doneOf(from(isoDay(RD + 1)))).toEqual(was);
  });
  it("a run from the start on holds the units whose core frame is not blasted, of TX orders only", () => {
    const xs = held(), tx = new Set(baseOut.result.orders.filter((o) => o.lineLabel === "TX").map((o) => String(o.key)));
    expect(xs.length).toBeGreaterThan(0);
    expect(xs.every((x) => tx.has(x.key))).toBe(true);
    expect([...doneOf(from(isoDay(RD)))].every(([k, n]) => n <= was.get(k)!)).toBe(true);
  });
  it("a blasting paper frees the unit", () => {
    const x = held()[0], o = baseOut.result.orders.find((y) => String(y.key) === x.key)!, P = baseOut.PLAN.TX;
    const plan = base.plans.TX.find((r) => r[P.key] === o.key)!;
    const row = rowOf(LOG_COLS, { date: RD, shift: "Day", stage: "Shot Blasting", part: "Core", fg: plan[P.fg], bom: plan[P.bom], mo: plan[P.mo], qty: 1 });
    expect(doneOf(from(isoDay(RD), [row])).get(x.key)).toBe(x.now + 1);
  });
});

describe("ADR 0139: a transformer model whose order is not on the plan yet", () => {
  // two orders of one BoM are enough: any model the plan holds, with its orders taken off, is a model with no order
  const P = baseOut.PLAN.TX, MODEL = "99999E11M11", MO = "PF01/MO/99999";
  const row = (stage: string, part: string, qty: number, more: Partial<Record<keyof typeof LOG_COLS, Cell>> = {}) => record({ date: RD, shift: "Day", stage, part, qty, bom: MODEL, ...more });
  const dept = (out: TrackOutput, stage: string, component: string) => out.result.production.depts.find((d) => d.group === "TX" && d.stage === stage && d.component === component)!;
  const unitsOf = (out: TrackOutput, stage: string, component: string) => dept(out, stage, component).units ?? 0;
  const rows = [row("Welding", "Core", 2), row("Shot Blasting", "Core", 3), row("Welding", "Fins", 9, { shift: "Night" }), row("Painting", "Tank", 2)];
  const without = run(withLog(...rows));
  /** The same Log once the model's order is on the plan: a plan row and its stage rows copied off an open order. */
  const like = txOpen("Tank"), planned = (() => {
    const inp = structuredClone(withLog(...rows)), src = inp.plans.TX.find((r) => r[P.key] === like.key)!, key = "TX-99999";
    inp.plans.TX.push(src.map((v, i) => (i === P.key ? key : i === P.bom ? MODEL : i === P.mo ? MO : v)));
    inp.calc.push(...inp.calc.filter((c) => c[CALC_COLS.moKey] === like.key).map((c) => c.map((v, i) => (i === CALC_COLS.moKey ? key : i === CALC_COLS.opening ? "" : v))));
    return run(inp);
  })();

  it("counts in the day's figures of its line, on no order, and says so", () => {
    expect(unitsOf(without, "Welding", "Core")).toBe(unitsOf(baseOut, "Welding", "Core") + 2);
    expect(unitsOf(without, "Shot Blasting", "Core")).toBe(unitsOf(baseOut, "Shot Blasting", "Core") + 3);
    expect(unitsOf(without, "Welding", "Fins")).toBe(unitsOf(baseOut, "Welding", "Fins") + 9);
    expect(unitsOf(without, "Painting", "Tank")).toBe(unitsOf(baseOut, "Painting", "Tank") + 2);
    expect(dept(without, "Welding", "Fins").noOrder).toEqual([{ bom: MODEL, day: 0, night: 9 }]);
    expect(dept(without, "Welding", "Fins").overNight).toBe(dept(baseOut, "Welding", "Fins").overNight);
    const said = without.result.logChecks.slice(-4);
    expect(said.map((c) => [c.check, c.line, c.placements.length])).toEqual(rows.map(() => [`✓ · no order for ${MODEL} yet`, "TX", 0]));
    // no order moves
    expect(ordersOf(without)).toEqual(ordersOf(baseOut));
  });
  it("counts once when its order is on the plan: the same day's figures, now on the order", () => {
    for (const [stage, part] of [["Welding", "Core"], ["Shot Blasting", "Core"], ["Welding", "Fins"], ["Painting", "Tank"]]) {
      expect(unitsOf(planned, stage, part)).toBe(unitsOf(without, stage, part));
      expect(dept(planned, stage, part).noOrder).toEqual([]);
    }
    expect(planned.result.logChecks.slice(-4).every((c) => !c.check.includes("no order for"))).toBe(true);
    expect(planned.result.logChecks.at(-1)!.placements.map((p) => p.units)).toEqual([2]);
  });
  it("shows cut pieces of a model with no parts map as pieces, never units", () => {
    const cut = run(withLog(row("Cutting", "Tank", 28, { machine: "Bodor 1 (B4-09)", partsNo: "1" })));
    expect(unitsOf(cut, "Cutting", "Tank")).toBe(unitsOf(baseOut, "Cutting", "Tank"));
    expect(dept(cut, "Cutting", "Tank").pieces).toBe(dept(baseOut, "Cutting", "Tank").pieces + 28);
  });
  it("says a bending paper is counted by its cutting, and names the model of blasted pieces", () => {
    const out = run(withLog(row("Bending", "Tank", 4, { partsNo: "1" }), row("Shot Blasting", "Core", 2, { partsNo: "1" })));
    expect(out.result.logChecks.at(-2)!.placed).toMatch(/^TX bending = cutting/);
    expect(dept(out, "Shot Blasting", "Core").loose).toContainEqual({ ref: MODEL, part: "Part 1", pcs: 2 });
  });
  it("never meets a BoM the plans hold, however many FGs list it", () => {
    const boms = [...new Set(base.plans.TX.map((r) => String(r[P.bom] ?? "")).filter((b) => /^\d{5}E/.test(b)))];
    const out = run(withLog(...boms.map((bom) => row("Welding", "Core", 1, { bom }))));
    expect(out.result.logChecks.slice(-boms.length).filter((c) => c.check.includes("no order for"))).toEqual([]);
  });
  it("leaves a row that names no model, or a part no transformer has, as it was: pieces only", () => {
    const out = run(withLog(row("Welding", "Core", 2, { bom: "" }), row("Welding", "Logo plate", 2)));
    expect(out.result.logChecks.slice(-2).map((c) => c.check.startsWith("✓ · pieces only"))).toEqual([true, true]);
    expect(unitsOf(out, "Welding", "Core")).toBe(unitsOf(baseOut, "Welding", "Core"));
  });
});

describe("ADR 0143: an older day shows only what was recorded up to it", () => {
  const stagesOf = (out: TrackOutput) => orderPartsOf(out).flatMap((b) => b.components.flatMap((c) => c.stages.map((s) => [b.key, c.component, s.stage, s.done, s.left].join(" | "))));
  // the loose pieces (which parts a stage lists, and which rows are whole components, still reads the whole Log)
  const looseOf = (out: TrackOutput) => orderPartsOf(out).flatMap((b) => b.components.flatMap((c) => c.stages.flatMap((s) => s.parts.filter((p) => p.loose > 0).map((p) => [b.key, c.component, s.stage, p.no, p.done, p.loose].join(" | ")))));
  const statusOf = (out: TrackOutput) => out.result.orders.map((o) => [o.key, o.planStatus]);
  const after = (d: number) => (r: readonly Cell[]) => isNum(r[LOG_COLS.date]) && (r[LOG_COLS.date] as number) > d;

  for (const rd of ENG.logDays(base).slice(1)) it(`day ${rd}: the stages, parts and status are those of a Log that ends on it`, () => {
    expect(base.log.some(after(rd))).toBe(true);
    const whole = run({ ...base, rd }), cut = run({ ...base, rd, log: base.log.map((r) => (after(rd)(r) ? r.map(() => "") : r)) });
    expect(stagesOf(whole)).toEqual(stagesOf(cut));
    expect(looseOf(whole)).toEqual(looseOf(cut));
    expect(whole.plans.TX.grid).toEqual(cut.plans.TX.grid);
    expect(whole.plans.MB.grid).toEqual(cut.plans.MB.grid);
    expect(whole.plans.LV.grid).toEqual(cut.plans.LV.grid);
    expect(statusOf(whole)).toEqual(statusOf(cut));
  });

  it("a paper of the day after moves the day after, not the day", () => {
    const day = ENG.logDays(base)[0], o = txOpen("Top Cover");
    const inp = withLog(record({ date: day + 1, shift: "Day", stage: "Painting", fg: o.fg, mo: o.mo, part: "Top Cover", qty: Number(o.planned) }));
    const was = Number(cellOf(run({ ...base, rd: day }), o.key, "Painting", "Top Cover")) || 0;
    expect(Number(cellOf(run({ ...inp, rd: day }), o.key, "Painting", "Top Cover")) || 0).toBe(was);
    expect(cellOf(run({ ...inp, rd: day + 1 }), o.key, "Painting", "Top Cover")).toBe(Number(o.planned));
  });
});
