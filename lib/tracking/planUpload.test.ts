import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { applyTxPlanDiff, changeKinds, monthOfName, movedOrders, orderMonthsOf, orderOf, planMonthsOf, readTxPlanSheet, reasonAskedOf, txPlanDiff, typedOrderFile } from "./planUpload";
import { notNeededItems } from "./planMarks";
import { trTrackerRows } from "./oldTracker";

// The TX monthly plan file into the plan list (D219). Fixture: Beda's 12-2026 Rev_2.0 file (sent 09-12 17:18) on the
// sheet's list before D214; D214 + D216 applied the same file by hand, so the upload must give the same orders.

const root = new URL("../../", import.meta.url);
const file = JSON.parse(readFileSync(new URL("data/tracking/tx-plan-12-2026-rev2.json", root), "utf8")) as { sheet: string; grid: unknown[][] };
const mo = (r: readonly Cell[]) => String(r[7]).trim();

describe("reading the monthly plan file", () => {
  it("the month from the sheet or the file name", () => {
    expect(monthOfName("12-2026")).toBe("Dec-2026");
    expect(monthOfName("11-2026 Rev_4.0.xlsx")).toBe("Nov-2026");
    expect(monthOfName("Sheet1")).toBeNull();
    expect(monthOfName("13-2026")).toBeNull();
  });

  it("82 orders / 891 units in the plan's columns, the MO cleaned of no-break spaces", () => {
    const f = readTxPlanSheet(file.grid, file.sheet);
    expect(f.issues).toEqual([]);
    expect(f.month).toBe("Dec-2026");
    expect(f.lines.length).toBe(82);
    expect(f.lines.reduce((s, l) => s + Number(l[14]), 0)).toBe(891);
    const r = f.lines.find((l) => mo(l) === "PF01/MO/45280")!;
    expect([r[0], r[3], r[6], r[8], r[9], r[14]]).toEqual(["Dec-2026", "S01370-1", "FG-10004", "10004E13M14", 1500, 4]);
  });

  it("refuses another layout, a bad quantity and an order twice", () => {
    const other = file.grid.map((r) => [...r]);
    other[0][12] = "Units";
    expect(readTxPlanSheet(other, "12-2026").issues[0]).toMatch(/not the TX monthly plan layout: column M should read qty/);
    const bad = file.grid.map((r) => [...r]);
    bad[2][12] = 1.5;
    bad[4][5] = bad[3][5];
    const issues = readTxPlanSheet(bad, "12-2026").issues;
    expect(issues.some((i) => /row 3 .*not a whole number/.test(i))).toBe(true);
    expect(issues.some((i) => /row 5: .* is also on row 4/.test(i))).toBe(true);
  });

  it("an outsourced core or tank takes its plan cells out (OSP)", () => {
    const g = file.grid.map((r) => [...r]);
    g[2][15] = "OSP";
    const r = readTxPlanSheet(g, "12-2026").lines[0];
    expect(r.slice(21, 26)).toEqual(Array(5).fill("OSP"));
    expect(r.slice(31, 36)).toEqual(Array(5).fill(""));
  });
});

describe("the Dec Rev 2.0 file on the list before D214", () => {
  let inp: TrackInputs;
  beforeAll(() => { inp = JSON.parse(gunzipSync(readFileSync(new URL("data/tracking/sheet-final-2026-12-09.json.gz", root))).toString()); });
  const diff = () => txPlanDiff(readTxPlanSheet(file.grid, file.sheet), inp.plans.TX, inp.calc, inp.pmap);

  it("27 new orders / 301 units after the list's last order, 49412 25 -> 0, 39835-001 moved from Nov (#739)", () => {
    const d = diff();
    expect(d.added.length).toBe(27);
    expect(d.added.reduce((s, a) => s + Number(a.cells[14]), 0)).toBe(301);
    expect(d.added.map((a) => a.cells[55])).toEqual(Array.from({ length: 27 }, (_, i) => `TX-${145 + i}`));
    expect(d.insertAt).toBe(inp.plans.TX.length);
    expect(d.changed.map((c) => [c.mo, c.set.map((s) => [s.field, s.was, s.now])])).toEqual([["PF01/MO/39835-001", [["Month", "Nov-2026", "Dec-2026"]]], ["PF01/MO/49412", [["Quantity", 25, 0], ["Remarks", "", "25 Units shifted to Jan"]]]]);
    expect(d.otherMonth).toEqual([]);
    expect(d.notInFile).toEqual([]);
    expect(d.added.filter((a) => a.unknownBom)).toEqual([]);
  });

  it("the Dec orders count as D214 + D216 made them by hand (openings aside), 39835-001 moved in: the list Dec 891 units", () => {
    const d = diff();
    const after = applyTxPlanDiff(inp.plans.TX, inp.calc, d);
    const P = ENG.computeAll({ ...inp, plans: { ...inp.plans, TX: after.plan }, calc: after.calc }).plans.TX;
    const rows = after.plan.slice(3);
    const dec = rows.filter((r) => r[0] === "Dec-2026");
    expect(dec.reduce((s, r) => s + Number(r[14]), 0)).toBe(891);
    // the moved order keeps its row, key and production (#739)
    const nov = inp.plans.TX.findIndex((r) => mo(r) === "PF01/MO/39835-001");
    expect([after.plan[nov][0], after.plan[nov][55]]).toEqual(["Dec-2026", inp.plans.TX[nov][55]]);
    const of = (m: string) => { const k = rows.findIndex((r) => mo(r) === `PF01/MO/${m}`); return { done: Number(P.sum[k][1]) || 0, status: P.status[k][0] }; };
    expect(of("45406-001")).toEqual({ done: 78, status: "Finished" });
    expect(of("45406-003").done).toBe(1);
    // every order already in the list before keeps its row and figures, 49412 aside, and the orders of an FG the file
    // added an order to: an added MO can come before them in the FG's plan order, its queue (ADR 0081)
    const before = ENG.computeAll(inp).plans.TX, had = new Set(inp.plans.TX.slice(3).map(mo)), FG = ENG.PLAN.TX.fg;
    const addedFgs = new Set(rows.filter((r) => !had.has(mo(r))).map((r) => String(r[FG])));
    inp.plans.TX.slice(3).forEach((r, k) => { if (mo(r) !== "PF01/MO/49412" && mo(r) !== "PF01/MO/45406-003" && !addedFgs.has(String(r[FG]))) expect([mo(rows[k]), P.sum[k]]).toEqual([mo(r), before.sum[k]]); });
    expect(inp.plans.TX.slice(3).filter((r) => addedFgs.has(String(r[FG]))).length).toBeLessThan(40); // the check still covers most of the list
  }, 30_000); // two full engine runs: ~5.5 s on CI

  it("the same file again on the list it made changes nothing", () => {
    const after = applyTxPlanDiff(inp.plans.TX, inp.calc, diff());
    const again = txPlanDiff(readTxPlanSheet(file.grid, file.sheet), after.plan, after.calc, inp.pmap);
    expect([again.added.length, again.changed.length, again.calc.length]).toEqual([0, 0, 0]);
  });

  it("a month before the last goes after that month's last order", () => {
    const nov = file.grid.map((r) => [...r]);
    nov[2][5] = "PF01/MO/99999-001";
    const d = txPlanDiff(readTxPlanSheet(nov.slice(0, 3), "11-2026"), inp.plans.TX, inp.calc, inp.pmap);
    const lastNov = inp.plans.TX.reduce((a, r, i) => (r[0] === "Nov-2026" ? i : a), -1);
    expect(d.insertAt).toBe(lastNov + 1);
    expect(d.notInFile.length).toBe(inp.plans.TX.filter((r) => r[0] === "Nov-2026").length);
  });

  it("an order in two months: each month's revision changes its own month's row (audit LOG-13)", () => {
    const MO = "PF01/MO/39835-001";
    const nov = inp.plans.TX.findIndex((r) => mo(r) === MO && r[0] === "Nov-2026");
    // the same MO carried into Dec as well (D215), after the list's orders
    const plan = [...inp.plans.TX, [...inp.plans.TX[nov]].map((c, k) => (k === 0 ? "Dec-2026" : k === 14 ? 2 : c))];
    const dec = plan.length - 1;
    // the Dec file (39835-001 is in it): the Dec row changes, the Nov row stays
    const d = txPlanDiff(readTxPlanSheet(file.grid, file.sheet), plan, inp.calc, inp.pmap);
    expect(d.otherMonth).toEqual([]);
    expect(d.changed.filter((c) => c.mo === MO).map((c) => c.at)).toEqual([dec]);
    // a Nov revision of it: the Nov row changes, the Dec row stays
    const novFile = file.grid.filter((r, i) => i < 2 || String(r[5]).replace(/ /g, " ").trim() === MO).map((r, i) => (i < 2 ? [...r] : r.map((c, k) => (k === 12 ? Number(inp.plans.TX[nov][14]) + 1 : c))));
    const n = txPlanDiff(readTxPlanSheet(novFile, "11-2026"), plan, inp.calc, inp.pmap);
    expect(n.changed.map((c) => [c.mo, c.at, c.set.map((s) => s.field)])).toEqual([[MO, nov, ["Quantity"]]]);
    const after = applyTxPlanDiff(plan, inp.calc, n);
    expect([after.plan[nov][14], after.plan[dec][14]]).toEqual([Number(inp.plans.TX[nov][14]) + 1, 2]);
  });
});

describe("the orders a plan change moves", () => {
  it("45406-003 gives 20 units to the new older 45406-001; the new orders with units done are listed", () => {
    const inp = JSON.parse(gunzipSync(readFileSync(new URL("data/tracking/sheet-final-2026-12-09.json.gz", root))).toString()) as TrackInputs;
    const after = applyTxPlanDiff(inp.plans.TX, inp.calc, txPlanDiff(readTxPlanSheet(file.grid, file.sheet), inp.plans.TX, inp.calc, inp.pmap));
    const b = ENG.computeAll(inp).plans.TX, a = ENG.computeAll({ ...inp, plans: { ...inp.plans, TX: after.plan }, calc: after.calc }).plans.TX;
    const moved = movedOrders(inp.plans.TX, b, after.plan, a);
    const of = (m: string) => moved.find((x) => x.mo === `PF01/MO/${m}`);
    expect(of("45406-003")).toMatchObject({ was: { done: 21 }, now: { done: 1 } });
    expect(of("45406-001")).toMatchObject({ was: null, now: { done: 78, status: "Finished" } });
    expect(moved.every((x) => x.was === null ? x.now.done > 0 : x.was.done !== x.now.done || x.was.status !== x.now.status)).toBe(true);
  });
});

describe("the new orders' stage rows", () => {
  it("each Dec order gets the stage rows D214 gave it (openings aside)", () => {
    const inp = JSON.parse(gunzipSync(readFileSync(new URL("data/tracking/sheet-final-2026-12-09.json.gz", root))).toString()) as TrackInputs;
    const sql = readFileSync(new URL("scripts/data-changes/2026-12-09-tx-plan-d214.sql", root), "utf8").split("\n");
    const json = (l: string, re: RegExp) => { const m = re.exec(l); return m ? (JSON.parse(m[1]) as Cell[]) : null; };
    const moOfKey = new Map(sql.map((l) => json(l, /VALUES \('plan:TX',\d+,\$j\$(.*?)\$j\$::jsonb/)).filter((r): r is Cell[] => !!r).map((r) => [String(r[55]), mo(r)]));
    const stagesOf = (rows: Cell[][], keyMo: (k: string) => string | undefined) => {
      const by = new Map<string, string[]>();
      for (const r of rows) { const m = keyMo(String(r[0])); if (m) by.set(m, [...(by.get(m) ?? []), `${r[3]}|${r[5]}|${r[6]}`]); }
      return by;
    };
    const d214 = stagesOf(sql.map((l) => json(l, /SELECT 'calc', m\+\d+, \$j\$(.*?)\$j\$::jsonb/)).filter((r): r is Cell[] => !!r), (k) => moOfKey.get(k));
    const d = txPlanDiff(readTxPlanSheet(file.grid, file.sheet), inp.plans.TX, inp.calc, inp.pmap);
    const keyMo = new Map(d.added.map((a) => [String(a.cells[55]), mo(a.cells)]));
    const ours = stagesOf(d.calc, (k) => keyMo.get(k));
    expect(ours.size).toBe(27);
    for (const [m, st] of ours) expect(st).toEqual(d214.get(m));
  });
});

describe("one order typed by hand", () => {
  const inp = JSON.parse(gunzipSync(readFileSync(new URL("data/tracking/sheet-final-2026-12-09.json.gz", root))).toString()) as TrackInputs;
  it("a new order: checked, marked like a file's, after its month's last order; the month's other orders untouched", () => {
    expect(typedOrderFile({ month: "Dec", mo: "x45280", bom: "", qty: 1.5 }).issues.length).toBe(4);
    // only the months the form offers; the short MO the screens show gets its prefix back
    const months = planMonthsOf(inp.plans.TX);
    expect(typedOrderFile({ month: "Mar-2031", mo: "99999-001", bom: "B", qty: 1 }, null, months).issues).toEqual(["pick the plan month"]);
    expect(typedOrderFile({ month: "Jan-2027", mo: "99999-001", bom: "B", qty: 1 }, null, months).lines[0][7]).toBe("PF01/MO/99999-001");
    const f = typedOrderFile({ month: "Dec-2026", mo: " pf01/mo/99999-001 ", bom: "10004E13M14", qty: 3, tankOsp: true });
    expect(f.issues).toEqual([]);
    const d = txPlanDiff(f, inp.plans.TX, inp.calc, inp.pmap);
    expect(d.added.map((a) => [a.mo, a.cells[0], a.cells[14], a.cells[31]])).toEqual([["PF01/MO/99999-001", "Dec-2026", 3, "OSP"]]);
    expect([d.notInFile.length, d.changed.length]).toEqual([0, 0]);
  });

  it("an order of the list: the quantity and remark typed, its month and the rest of its model kept; its figures read back", () => {
    const o = orderOf(inp.plans.TX, "PF01/MO/49412")!;
    expect([o.month, o.qty]).toEqual(["Dec-2026", 25]);
    const d = txPlanDiff(typedOrderFile({ ...o, qty: 0, remark: "25 Units shifted to Jan", kva: 999, type: "Dry", month: "" }, o), inp.plans.TX, inp.calc, inp.pmap);
    expect(d.changed.map((c) => c.set.map((s) => [s.field, s.was, s.now]))).toEqual([[["Quantity", 25, 0], ["Remarks", "", "25 Units shifted to Jan"]]]);
    expect(d.added).toEqual([]);
    expect(orderOf(inp.plans.TX, "PF01/MO/0")).toBeNull();
    expect(orderOf(inp.plans.TX, "49412")?.mo).toBe("PF01/MO/49412");
    // the remark alone, or cleared
    const r = txPlanDiff(typedOrderFile({ ...o, remark: "waiting for core" }, o), inp.plans.TX, inp.calc, inp.pmap);
    expect(r.changed.map((c) => c.set.map((s) => [s.field, s.now]))).toEqual([[["Remarks", "waiting for core"]]]);
    expect(typedOrderFile({ ...o, qty: -1 }, o).issues).toEqual(["the quantity must be a whole number from 0 to 9999"]);
  });

  it("an order typed for a later month moves there with its row; a file of an earlier month leaves a later order (#739)", () => {
    const o = orderOf(inp.plans.TX, "PF01/MO/39835-001")!;
    expect(o.month).toBe("Nov-2026");
    const d = txPlanDiff(typedOrderFile({ ...o, month: "Dec-2026" }, o), inp.plans.TX, inp.calc, inp.pmap);
    expect(d.changed.map((c) => [c.mo, c.set.map((s) => [s.field, s.was, s.now])])).toEqual([["PF01/MO/39835-001", [["Month", "Nov-2026", "Dec-2026"]]]]);
    expect([d.added, d.otherMonth]).toEqual([[], []]);
    // an Oct file that lists it: Nov is later, it stays
    const back = txPlanDiff(typedOrderFile({ ...o, month: "Oct-2026" }, o), inp.plans.TX, inp.calc, inp.pmap);
    expect([back.changed, back.otherMonth]).toEqual([[], [{ mo: "PF01/MO/39835-001", month: "Nov-2026" }]]);
  });

  it("an MO in two plan months is changed in the month picked, never in its first (REC-7)", () => {
    const P = ENG.PLAN.TX, plan = inp.plans.TX.map((r) => [...r]);
    const i = plan.findIndex((r) => String(r[P.mo]).trim() === "PF01/MO/49412");
    const nov = [...plan[i]];
    nov[P.month] = "Nov-2026";
    nov[P.qty] = 5;
    plan.splice(i, 0, nov); // its November row first in the list
    expect(orderMonthsOf(plan, "49412")).toEqual(["Nov-2026", "Dec-2026"]);
    expect(orderOf(plan, "49412")).toMatchObject({ month: "Nov-2026", qty: 5 }); // no month: its first row
    const dec = orderOf(plan, "49412", "Dec-2026")!;
    expect([dec.month, dec.qty]).toEqual(["Dec-2026", 25]);
    expect(orderOf(plan, "49412", "Jan-2027")).toBeNull();
    // December's quantity typed: December's row changes, November's stays 5
    const d = txPlanDiff(typedOrderFile({ ...dec, qty: 20 }, dec), plan, inp.calc, inp.pmap);
    expect(d.changed.map((c) => [c.mo, c.set.map((x) => [x.field, x.was, x.now])])).toEqual([["PF01/MO/49412", [["Quantity", 25, 20]]]]);
    const after = applyTxPlanDiff(plan, inp.calc, d).plan;
    expect(after.filter((r) => String(r[P.mo]).trim() === "PF01/MO/49412").map((r) => [r[P.month], r[P.qty]])).toEqual([["Nov-2026", 5], ["Dec-2026", 20]]);
  });

  it("an order's BoM corrected by hand (#400): its marks follow the new BoM, a reason asked; the old BoM's orders untouched", () => {
    const P = ENG.PLAN.TX, o = orderOf(inp.plans.TX, "PF01/MO/49412")!;
    // a BoM of the list whose orders lack other items than this order's
    const other = inp.plans.TX.slice(3).find((r) => String(r[P.bom]).trim() && String(r[P.bom]).trim() !== o.bom && notNeededItems(r).join() !== notNeededItems(inp.plans.TX.find((x) => String(x[P.mo]).trim() === o.mo)!).join())!;
    const d = txPlanDiff(typedOrderFile({ ...o, bom: String(other[P.bom]) }, o), inp.plans.TX, inp.calc, inp.pmap);
    const [c] = d.changed;
    expect(c.set.map((s) => s.field)).toEqual(["BoM", "Not needed"]);
    expect(notNeededItems(c.next)).toEqual(notNeededItems(other));
    expect([c.next[P.qty], c.next[P.key], c.next[P.mo]]).toEqual([o.qty, inp.plans.TX[c.at][P.key], "PF01/MO/49412"]);
    expect(reasonAskedOf(d.changed)).toBe("Say why the order's model is corrected.");
    const after = applyTxPlanDiff(inp.plans.TX, inp.calc, d).plan;
    expect(after.filter((r, i) => i !== c.at)).toEqual(inp.plans.TX.filter((r, i) => i !== c.at));
    // the FG alone: no marks moved; a quantity or remark only: no reason asked
    const fg = txPlanDiff(typedOrderFile({ ...o, fg: "FG-X" }, o), inp.plans.TX, inp.calc, inp.pmap).changed[0];
    expect([fg.set.map((s) => s.field), changeKinds(fg.set)]).toEqual([["FG"], { cancel: false, model: true }]);
    expect(reasonAskedOf(txPlanDiff(typedOrderFile({ ...o, qty: 20 }, o), inp.plans.TX, inp.calc, inp.pmap).changed)).toBeNull();
  });

  it("an order cancelled (#400): quantity 0 asks why; the Plan Tracker counts it closed with nothing to make", () => {
    const o = orderOf(inp.plans.TX, "PF01/MO/49412")!;
    const d = txPlanDiff(typedOrderFile({ ...o, qty: 0 }, o), inp.plans.TX, inp.calc, inp.pmap);
    expect(reasonAskedOf(d.changed)).toBe("Say why the order is cancelled.");
    const row = trTrackerRows(ENG.computeAll({ ...inp, plans: { ...inp.plans, TX: applyTxPlanDiff(inp.plans.TX, inp.calc, d).plan } })).find((r) => r.mo === "PF01/MO/49412")!;
    expect([row.required, row.remaining, row.status]).toEqual([0, 0, "closed"]);
  });

  it("a file's BoM difference is applied only when ticked (#400)", () => {
    const P = ENG.PLAN.TX, i = inp.plans.TX.findIndex((r) => String(r[P.mo]).trim() === "PF01/MO/49412");
    const line = [...inp.plans.TX[i]].slice(0, P.key + 1);
    line[P.bom] = "14005E19M16";
    const file = { line: "TX" as const, month: String(line[P.month]), lines: [line], issues: [] };
    const off = txPlanDiff(file, inp.plans.TX, inp.calc, inp.pmap).changed;
    expect(off.map((c) => [c.set.length, c.kept.map((k) => [k.field, k.now])])).toEqual([[0, [["BoM", "14005E19M16"]]]]);
    const on = txPlanDiff(file, inp.plans.TX, inp.calc, inp.pmap, new Set(["PF01/MO/49412"])).changed[0];
    expect([on.set[0].field, on.kept.length, on.next[P.bom]]).toEqual(["BoM", 0, "14005E19M16"]);
  });

  it("the months offered: the next one first, then the list's newest first", () => {
    expect(planMonthsOf(inp.plans.TX)).toEqual(["Jan-2027", "Dec-2026", "Nov-2026"]);
  });
});
