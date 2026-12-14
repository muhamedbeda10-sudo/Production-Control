import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { applyTxPlanDiff, changeKinds, reasonAskedOf } from "./planUpload";
import { lvTrackerRows } from "./oldTracker";
import { boxColumns, boxMonthTotals, boxMovedOrders, boxOrderMonthsOf, boxOrderOf, boxPlanDiff, boxPlanMonthsOf, readBoxPlanSheet, typedBoxOrderFile } from "./boxPlanUpload";

// The LV panels' and meter boxes' monthly plan files into the engine's LV and MB plans (#243). Fixtures: Beda's
// December files from planning (sent 10-12): "Sub-Station Production Plan 12-2026 Rev-1.0" and "Meter Box Production
// Plan 12-2026", against the sheet's last state (09-12).

const root = new URL("../../", import.meta.url);
const load = (name: string) => JSON.parse(readFileSync(new URL(`data/tracking/${name}`, root), "utf8")) as { sheet: string; grid: unknown[][] };
const lvFile = load("lv-plan-12-2026-rev1.json"), mbFile = load("mb-plan-12-2026.json");
const LV = ENG.PLAN.LV, MB = ENG.PLAN.MB;

describe("reading the files", () => {
  it("finds the columns by their header, a moved one too", () => {
    expect(boxColumns(lvFile.grid[0], "LV").missing).toEqual([]);
    expect(boxColumns(mbFile.grid[0], "MB").missing).toEqual([]);
    expect(boxColumns(lvFile.grid[0], "LV").cols).toMatchObject({ soi: 1, product: 4, fg: 5, mo: 7, bom: 8, sec: 9, qty: 10, osp: 11 });
    const moved = mbFile.grid.map((r) => [r[8], ...r.slice(0, 8), ...r.slice(9)]);
    const f = readBoxPlanSheet("MB", moved, mbFile.sheet);
    expect(f.issues).toEqual([]);
    expect(f.lines.reduce((s, l) => s + Number(l[MB.qty]), 0)).toBe(923 + 4029 + 4544);
  });

  it("the Sub-Station file: 25 panels / 229 units in the LV plan's columns", () => {
    const f = readBoxPlanSheet("LV", lvFile.grid, lvFile.sheet);
    expect(f.issues).toEqual([]);
    expect(f.month).toBe("Dec-2026");
    expect(f.lines.length).toBe(25);
    expect(f.lines.reduce((s, l) => s + Number(l[LV.qty]), 0)).toBe(229);
    const r = f.lines.find((l) => l[LV.mo] === "SF01/MO/11956-003")!;
    expect([r[1], r[2], r[3], r[4], r[6], r[7], r[8], r[9], r[10]]).toEqual(["Dec-2026", "S01185-1", "USS", "FG-SUSA-8569114", "FG-SUSA-8569114", 908569114, 10, 0, 10]);
    expect(r.length).toBe(LV.key + 1);
  });

  it("ADR 0027: the Meter Box file: the 3 SMB orders in, the CT MB and Remote MB left out and listed; the one bought outside whole marked OSP", () => {
    const f = readBoxPlanSheet("MB", mbFile.grid, mbFile.sheet);
    expect(f.issues).toEqual([]);
    expect(f.lines.map((l) => l[MB.product])).toEqual(["SMB Repair", "SMB GI V2.1", "SMB GI V2.3"]);
    expect(f.lines.reduce((s, l) => s + Number(l[MB.qty]), 0)).toBe(923 + 4029 + 4544);
    expect(f.skipped!.length).toBe(43);
    expect(new Set(f.skipped!.map((x) => x.product))).toEqual(new Set(["CT MB", "Remote MB"]));
    const osp = f.lines.filter((l) => l.includes("OSP"));
    expect(osp.map((l) => l[MB.mo])).toEqual(["SF01/MO/16630-002"]);
    expect(osp[0].slice(MB.doneFrom, MB.doneTo + 1).every((v) => v === "OSP")).toBe(true);
    expect(f.lines[0][6]).toBe(""); // a meter box file has no BoM: the design number stays blank
  });

  it("ADR 0027: refuses another layout, a product that is not a panel, a bad quantity, an order twice and a part bought outside", () => {
    expect(readBoxPlanSheet("LV", mbFile.grid, mbFile.sheet).issues[0]).toMatch(/not the LV panels \(Sub-Station\) plan layout: no bom/i);
    const bad = lvFile.grid.map((r) => [...r]);
    bad[2][4] = "FP 5W GI";
    bad[3][10] = 1.5;
    bad[5][7] = bad[4][7];
    const issues = readBoxPlanSheet("LV", bad, "12-2026").issues;
    expect(issues.some((i) => /row 3 .*"FP 5W GI" is not a panel/.test(i))).toBe(true);
    expect(issues.some((i) => /row 4 .*not a whole number/.test(i))).toBe(true);
    expect(issues.some((i) => /row 6: .* is also on row 5/.test(i))).toBe(true);
    const part = mbFile.grid.map((r) => [...r]);
    part[2][9] = 100;
    expect(readBoxPlanSheet("MB", part, "12-2026").issues[0]).toMatch(/OSP "100" of 923/);
    const lvPart = lvFile.grid.map((r) => [...r]);
    lvPart[2][11] = 3;
    expect(readBoxPlanSheet("LV", lvPart, "12-2026").issues[0]).toMatch(/only the whole enclosure/);
    const asText = mbFile.grid.map((r) => [...r]);
    asText[4][9] = "4544";
    expect(readBoxPlanSheet("MB", asText, "12-2026").issues).toEqual([]);
  });

  it("an outsourced enclosure takes its plan cells out (OSP), the skid base stays", () => {
    const g = lvFile.grid.map((r) => [...r]);
    g[2][11] = "OSP";
    const r = readBoxPlanSheet("LV", g, "12-2026").lines[0];
    expect(r.slice(11, 16)).toEqual(Array(5).fill("OSP"));
    expect(r.slice(16, 21)).toEqual(Array(5).fill(""));
  });
});

describe("the December files on the sheet's last state", () => {
  let inp: TrackInputs;
  beforeAll(() => { inp = JSON.parse(gunzipSync(readFileSync(new URL("data/tracking/sheet-final-2026-12-09.json.gz", root))).toString()); });
  const diffOf = (line: "LV" | "MB", file: { sheet: string; grid: unknown[][] }) => boxPlanDiff(readBoxPlanSheet(line, file.grid, file.sheet), inp.plans[line], inp.calc);

  it("LV: 4 new panels keyed LV-N<n> after December's last order, with the stage rows the engine gives a typed row", () => {
    const d = diffOf("LV", lvFile);
    expect(d.added.map((a) => a.mo)).toEqual(["SF01/MO/20100-002", "SF01/MO/20100-003", "SF01/MO/20293", "SF01/MO/10821"]);
    const keys = d.added.map((a) => a.cells[LV.key]);
    expect(new Set(keys).size).toBe(4);
    for (const k of keys) expect(inp.calc.some((r) => r[0] === k) || inp.plans.LV.some((r) => r[LV.key] === k)).toBe(false);
    expect(d.calc.length).toBe(4 * 10);
    expect(d.calc[0]).toEqual([keys[0], "", "LV", 11, "", "Cutting", "ENCLOSURE", ""]);
    expect(d.changed).toEqual([]);
    expect(d.notInFile.length).toBe(6); // the list's December panels the file no longer has: left as they are
    const decLast = Math.max(...inp.plans.LV.map((r, i) => (r[1] === "Dec-2026" ? i : 0)));
    expect(d.insertAt).toBe(decLast + 1);
  });

  it("a changed quantity is changed in place; FG / product / design differences are shown, not applied", () => {
    const g = lvFile.grid.map((r) => [...r]);
    const at = g.findIndex((r) => r[7] === "SF01/MO/11956-003");
    g[at][10] = 12;
    g[at][5] = "FG-OTHER";
    const c = diffOf("LV", { sheet: "12-2026", grid: g }).changed.find((x) => x.mo === "SF01/MO/11956-003")!;
    expect(c.set.map((s) => [s.field, s.was, s.now])).toEqual([["Quantity", 10, 12]]);
    expect(c.kept.map((s) => s.field)).toEqual(["FG"]);
  });

  it("MB: the 3 SMB orders new, before the TOT row, the bought-outside one with no stage rows", () => {
    const d = diffOf("MB", mbFile);
    expect(d.added.length).toBe(3);
    const tot = inp.plans.MB.findIndex((r, i) => i >= 3 && r[0] === "TOT");
    expect(d.insertAt).toBeLessThanOrEqual(tot);
    const osp = d.added.find((a) => a.mo === "SF01/MO/16630-002")!;
    expect(d.calc.some((r) => r[0] === osp.cells[MB.key])).toBe(false);
    expect(d.calc.filter((r) => r[0] === d.added[0].cells[MB.key]).length).toBeGreaterThan(0);
  });

  it("once applied, the same file changes nothing, and the engine counts the new orders", () => {
    for (const [line, file] of [["LV", lvFile], ["MB", mbFile]] as const) {
      const d = diffOf(line, file);
      const after = applyTxPlanDiff(inp.plans[line], inp.calc, d);
      const again = boxPlanDiff(readBoxPlanSheet(line, file.grid, file.sheet), after.plan, after.calc);
      expect(again.added).toEqual([]);
      expect(again.changed).toEqual([]);
      const [m0, q0] = boxMonthTotals(line, inp.plans[line], "Dec-2026"), [m1, q1] = boxMonthTotals(line, after.plan, "Dec-2026");
      expect(m1 - m0).toBe(d.added.length);
      expect(q1 - q0).toBe(d.added.reduce((s, a) => s + Number(a.cells[ENG.PLAN[line].qty]), 0));
      const before = ENG.computeAll(inp), now = ENG.computeAll({ ...inp, plans: { ...inp.plans, [line]: after.plan }, calc: after.calc });
      // one plan row per order: the new ones are counted, each with its plan quantity left to make
      expect(now.plans[line].sum.length - before.plans[line].sum.length).toBe(d.added.length);
      // nothing recorded is on a new order: no order already in the list moves
      expect(boxMovedOrders(line, inp.plans[line], before.plans[line], after.plan, now.plans[line])).toEqual([]);
    }
  }, 30_000); // four engine runs: slower on the CI runner (6 s there, PR #374)
});

describe("one order by hand", () => {
  let inp: TrackInputs;
  beforeAll(() => { inp = JSON.parse(gunzipSync(readFileSync(new URL("data/tracking/sheet-final-2026-12-09.json.gz", root))).toString()); });

  it("the months: the list's and the month after", () => {
    expect(boxPlanMonthsOf("LV", inp.plans.LV)[0]).toBe("Jan-2027");
    expect(boxPlanMonthsOf("MB", inp.plans.MB)).toContain("Dec-2026");
  });

  it("a new order is checked and goes into its month; an order of the list takes the quantity and its model typed", () => {
    const months = boxPlanMonthsOf("MB", inp.plans.MB);
    expect(typedBoxOrderFile("MB", { month: "Jan-2027", mo: "SF01/MO/99999", product: "CT MB", fg: "FG-SDMB-8421033", qty: 50 }, null, months).issues).toEqual([expect.stringMatching(/DMB or SMB/)]);
    const f = typedBoxOrderFile("MB", { month: "Jan-2027", mo: "sf01/mo/99999", product: "DMB GI V2.3", fg: "FG-LV-B-DMB-000002", qty: 50 }, null, months);
    expect(f.issues).toEqual([]);
    const d = boxPlanDiff(f, inp.plans.MB, inp.calc);
    expect(d.added.map((a) => [a.mo, a.cells[MB.week!], a.cells[MB.qty]])).toEqual([["SF01/MO/99999", "Jan-2027", 50]]);
    expect(typedBoxOrderFile("LV", { month: "Jan-2027", mo: "x", product: "FP", fg: "", qty: -1 }, null, months).issues.length).toBe(4);
    const o = boxOrderOf("LV", inp.plans.LV, "11956-003")!; // the short form the screens show
    expect(o).toMatchObject({ month: "Dec-2026", product: "USS", qty: 10 });
    const c = boxPlanDiff(typedBoxOrderFile("LV", { ...o, qty: 8 }, o), inp.plans.LV, inp.calc).changed;
    expect(c.map((x) => [x.mo, x.set.map((s) => [s.field, s.now]), x.kept])).toEqual([["SF01/MO/11956-003", [["Quantity", 8]], []]]);
    // its SOI and OSP stay the list's; a blank model field keeps the list's
    const same = boxPlanDiff(typedBoxOrderFile("LV", { ...o, qty: 8, soi: "X", osp: true, fg: "" }, o), inp.plans.LV, inp.calc).changed;
    expect(same.map((x) => x.set.map((s) => s.field))).toEqual([["Quantity"]]);
  });

  it("an order's model corrected by hand (#400): the product, FG and BOM typed; a product the line does not track refused", () => {
    const o = boxOrderOf("LV", inp.plans.LV, "11956-003")!;
    const f = typedBoxOrderFile("LV", { ...o, product: "PSS", fg: "FG-NEW-1", design: "D-9" }, o);
    expect(f.issues).toEqual([]);
    const [c] = boxPlanDiff(f, inp.plans.LV, inp.calc).changed;
    expect(c.set.map((s) => [s.field, s.was, s.now])).toEqual([["FG", o.fg, "FG-NEW-1"], ["Product", "USS", "PSS"], ["Design", o.design, "D-9"]]);
    expect([c.next[LV.product!], c.next[LV.fg], c.next[6], c.next[LV.qty]]).toEqual(["PSS", "FG-NEW-1", "D-9", o.qty]);
    expect(changeKinds(c.set)).toEqual({ cancel: false, model: true });
    expect(typedBoxOrderFile("LV", { ...o, product: "FP" }, o).issues).toEqual(["the product is USS or PSS"]);
    const m = boxOrderOf("MB", inp.plans.MB, boxOrderOf("MB", inp.plans.MB, String(inp.plans.MB.slice(3).find((r) => String(r[MB.mo]).includes("/MO/"))![MB.mo]))!.mo)!;
    expect(typedBoxOrderFile("MB", { ...m, product: "CT MB" }, m).issues).toEqual([expect.stringMatching(/DMB or SMB/)]);
  });

  it("an order cancelled by hand (#400): quantity 0, a cancel; the engine counts it closed on the Plan Tracker", () => {
    const o = boxOrderOf("LV", inp.plans.LV, "11956-003")!;
    const d = boxPlanDiff(typedBoxOrderFile("LV", { ...o, qty: 0 }, o), inp.plans.LV, inp.calc);
    expect(changeKinds(d.changed[0].set)).toEqual({ cancel: true, model: false });
    expect(reasonAskedOf(d.changed)).toBe("Say why the order is cancelled.");
    const plan = applyTxPlanDiff(inp.plans.LV, inp.calc, d).plan;
    const row = lvTrackerRows(ENG.computeAll({ ...inp, plans: { ...inp.plans, LV: plan } })).find((r) => r.mo === "SF01/MO/11956-003")!;
    expect([row.state.required, row.status]).toEqual([0, "closed"]);
  });

  it("a file's model difference is applied only when ticked (#400)", () => {
    const LVp = ENG.PLAN.LV, i = inp.plans.LV.findIndex((r) => String(r[LVp.mo]).trim() === "SF01/MO/11956-003");
    const line = [...inp.plans.LV[i]];
    line[LVp.fg] = "FG-FROM-FILE";
    const file = { line: "LV" as const, month: String(line[LVp.week!]), lines: [line], issues: [] };
    const off = boxPlanDiff(file, inp.plans.LV, inp.calc).changed;
    expect(off.map((c) => [c.set.length, c.kept.map((k) => [k.field, k.now])])).toEqual([[0, [["FG", "FG-FROM-FILE"]]]]);
    const on = boxPlanDiff(file, inp.plans.LV, inp.calc, new Set(["SF01/MO/11956-003"])).changed;
    expect(on.map((c) => [c.set.map((k) => [k.field, k.now]), c.kept.length, c.next[LVp.fg]])).toEqual([[[["FG", "FG-FROM-FILE"]], 0, "FG-FROM-FILE"]]);
  });

  it("an order typed for a later month moves there with its row and key; one in two months stays (#739)", () => {
    const LV = ENG.PLAN.LV, o = boxOrderOf("LV", inp.plans.LV, "11956-003")!;
    const d = boxPlanDiff(typedBoxOrderFile("LV", { ...o, month: "Jan-2027" }, o), inp.plans.LV, inp.calc);
    expect(d.changed.map((x) => [x.mo, x.set.map((s) => [s.field, s.was, s.now]), x.next[LV.key] === inp.plans.LV[x.at][LV.key]])).toEqual([["SF01/MO/11956-003", [["Month", "Dec-2026", "Jan-2027"]], true]]);
    expect([d.added, d.otherMonth]).toEqual([[], []]);
  });

  it("an MO in two plan months is found in the month picked (REC-7)", () => {
    const LV = ENG.PLAN.LV, plan = inp.plans.LV.map((r) => [...r]);
    const i = plan.findIndex((r) => String(r[LV.mo]).trim() === "SF01/MO/11956-003");
    const jan = [...plan[i]];
    jan[LV.week!] = "Jan-2027";
    jan[LV.qty] = 4;
    plan.splice(i + 1, 0, jan);
    expect(boxOrderMonthsOf("LV", plan, "11956-003")).toEqual(["Dec-2026", "Jan-2027"]);
    expect(boxOrderOf("LV", plan, "11956-003", "Jan-2027")).toMatchObject({ month: "Jan-2027", qty: 4 });
    expect(boxOrderOf("LV", plan, "11956-003")).toMatchObject({ month: "Dec-2026", qty: 10 });
    const o = boxOrderOf("LV", plan, "11956-003", "Jan-2027")!;
    const c = boxPlanDiff(typedBoxOrderFile("LV", { ...o, qty: 6 }, o), plan, inp.calc).changed;
    expect(c.map((x) => [x.mo, x.set.map((s) => [s.field, s.was, s.now])])).toEqual([["SF01/MO/11956-003", [["Quantity", 4, 6]]]]);
  });
});

