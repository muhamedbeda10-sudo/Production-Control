import { describe, expect, it } from "vitest";
import { dayDepts, type CameIn, type DeptFact } from "./dayDepts";
import { deptTitle } from "./deptParts";
import { rowDept } from "./paperGrid";
import { dayMachines, machinesTitle } from "./dayMachines";
import { answerMark, machineAsks } from "./machinePapers";
import { outsideGroups, type OutsideRow } from "./outsideGroups";

type Row = Parameters<typeof dayMachines>[1][number];
const row = (day: string, qty: number, more: Partial<Row> = {}): Row => ({ id: 1, day, shift: "Day", stage: "Bending", line: "MB", machine: "B1", qty, partsNo: "", voided: null, part: "Case", note: "", ...more });
/** 2026-03-07 (a Saturday) on, no day off among them but the 13th. */
const DAYS = ["01", "02", "03", "04", "05", "07", "08", "09", "10", "11", "12"].map((d) => `2026-03-${d}`), DAY = "2026-03-12", BEFORE = DAYS.slice(0, 10);

describe("the paper a machine owes (R025)", () => {
  const other = DAYS.map((d) => row(d, 5, { machine: "B2" })), wrote = (n: number) => BEFORE.slice(0, n).map((d) => row(d, 5));
  const ask = (rows: Row[], more: Partial<Parameters<typeof machineAsks>[0]> = {}) => machineAsks({ day: DAY, rows: [...other, ...rows], offDays: "0000100", missing: [], none: [], marks: new Set(), now: { today: "2026-03-14", hhmm: "09:00" }, ...more });
  it("asks about a machine that wrote the shift on 8 of the last 10 working days with papers, not on 7", () => {
    expect(ask(wrote(8)).asks).toMatchObject([{ machine: "B1", shift: "Day", worked: 8, of: 10, coming: false }]);
    expect(ask(wrote(7)).asks).toEqual([]);
  });
  it("asks nothing once its row is in, when it is said not to have worked, before the shift ends or on a day off", () => {
    expect(ask([...wrote(10), row(DAY, 1)]).asks).toEqual([]);
    expect(ask(wrote(10), { marks: new Set([answerMark("nowork", DAY, "Day", "B1")]) }).asks).toEqual([]);
    expect(ask(wrote(10), { marks: new Set([answerMark("coming", DAY, "Day", "b1 (doors)")]) }).asks).toMatchObject([{ coming: true }]);
    expect(ask(wrote(10), { now: { today: DAY, hhmm: "09:00" } }).asks).toEqual([]);
    expect(ask(wrote(10), { day: "2026-03-13" }).asks).toEqual([]);
  });
  it("leaves the machine to its department when that paper is the missing one", () => {
    const { asks: [mine] } = ask(wrote(10)), both = ask(wrote(10), { missing: [{ dept: mine.dept, shift: "Day" } as never] });
    expect(both.asks).toEqual([]);
    expect(both.under).toMatchObject([{ machine: "B1" }]);
  });
  it("asks nothing of a machine whose department, or whose line of it, was said to have made nothing", () => {
    const { asks: [{ dept: who }] } = ask(wrote(10)), said = (more: object) => ask(wrote(10), { none: [{ who, shift: "Day", ...more }] }).asks.length;
    expect([said({}), said({ line: "" }), said({ line: "MB" }), said({ line: "LV" }), said({ shift: "Night" })]).toEqual([0, 0, 0, 1, 1]);
  });
});

describe("the day's machines", () => {
  const usual = BEFORE.map((d) => row(d, 100)), of = (today: Row[], stops: { day: string; machine: string; hours: number }[] = []) => dayMachines([...usual, ...today], today, DAYS, () => "Bending", stops);
  it("sets day and night against the usual day, other work beside them", () => {
    const [m] = of([row(DAY, 30), row(DAY, 10, { shift: "Night", part: "Skid" }), row(DAY, 7, { extra: "Repair" })]);
    expect(m).toMatchObject({ machine: "B1", day: 30, night: 10, pieces: 40, usual: 100, state: "little", most: [{ what: "Case", n: 30 }, { what: "Skid", n: 10 }], other: [{ n: 7, sheets: false, kind: "Repair" }] });
    expect(m.diff).toBeCloseTo(-0.6);
    expect(machinesTitle([m])).toBe("1 machine made little");
  });
  it("names one that stood long or went over the orders, and puts a station that writes no machine last", () => {
    expect(of([row(DAY, 100)], [{ day: DAY, machine: "B1", hours: 10 }])[0]).toMatchObject({ state: "stood", stood: 10 });
    const went = { orders: 90, waiting: 0, outside: 10, nothing: 0, step: 0, already: 0, at: "outside" as const };
    expect(of([row(DAY, 5, { machine: "", stage: "Welding" }), row(DAY, 100, { went })]).map((m) => [m.machine, m.state])).toEqual([["B1", "over"], ["Welding MB", "few"]]);
  });
});

describe("what the day added up to (R026)", () => {
  const fact = (more: Partial<DeptFact>): DeptFact => ({ group: "TX", dept: "Painting", stage: "Painting", component: "Tank", units: 15, pieces: 60, target: 30, achieved: 0.5, ...more });
  const came = (more: Partial<CameIn> = {}): CameIn => ({ papers: [{ line: "TR", stage: "Painting", machine: "" }], missing: [], mtr: false, ...more });
  const of = (facts: DeptFact[], c: CameIn, works = true) => dayDepts({ day: DAY, facts, lines: ["TR", "LV"], came: c, waits: [], mtrTo: null, works })[0];
  it("a zero is a zero only where a paper came in", () => {
    const x = of([fact({}), fact({ group: "LV", units: 0, pieces: 0, achieved: 0 })], came({ missing: ["USS/MB Painting"] }));
    expect(x.cells.TR).toMatchObject([{ state: "made", share: 50 }]);
    expect(x.cells.LV).toMatchObject([{ state: "nopaper", share: null }]);
    expect(x.held).toContain("tank 15 whole units of 30");
    expect(x.held).toContain("No painting paper of the LV panels");
  });
  it("a line said to have made nothing did not work, while the department's other line still owes its paper (#1457)", () => {
    const facts = [fact({ group: "LV", units: 0, achieved: 0 }), fact({ group: "MB", units: 0, achieved: 0 })];
    const [x] = dayDepts({ day: DAY, facts, lines: ["LV", "MB"], came: came({ papers: [], missing: ["USS/MB Painting"], none: [{ who: "USS/MB Painting", line: "LV" }] }), waits: [], mtrTo: null, works: true });
    expect([x.cells.LV[0].state, x.cells.MB[0].state]).toEqual(["nowork", "nopaper"]);
  });
  it("one department's mark never hides the paper another owes for the same figure", () => {
    const c = came({ papers: [], missing: ["Punching LV/MB"], none: [{ who: "Bending LV/MB", line: "LV" }] });
    const [x] = dayDepts({ day: "2026-12-28", facts: [fact({ group: "LV", dept: "Bending", units: 0, achieved: 0 })], lines: ["LV"], came: c, waits: [], mtrTo: null, works: true });
    expect(x.cells.LV[0].state).toBe("nopaper");
  });
  it("nothing in and nothing asked for: it did not work", () => expect(of([fact({ units: 0, achieved: 0 })], came({ papers: [] }))).toMatchObject({ held: "", cells: { TR: [{ state: "nowork" }] } }));
  it("names the components with nothing made before the ones furthest under", () => {
    expect(of([fact({}), fact({ component: "Core", units: 0, pieces: 0 }), fact({ component: "Fins", units: null, pieces: 0 })], came()).held).toBe("Transformers: no whole core; tank 15 whole units of 30");
    expect(of([fact({ units: 0, pieces: 0, achieved: 0 })], came()).held).toBe("Transformers: no whole unit of any component");
  });
  it("says no whole unit of pieces that are counted in no unit (ADR 0129)", () => expect(of([fact({ units: null })], came()).held).toBe(""));
  it("a line with one step's paper is told which other step has none", () => {
    const steps = ["Cutting", "Bending"].map((dept) => fact({ group: "MB", dept, stage: dept, units: null }));
    const [x] = dayDepts({ day: DAY, facts: steps, lines: ["MB"], came: came({ papers: [{ line: "MB", stage: "Cutting", machine: "GF" }], missing: [rowDept({ stage: "Bending", machine: "", part: "", line: "MB" })] }), waits: [], mtrTo: null, works: true });
    expect(x.held).toBe("No bending paper of the meter boxes");
  });
  it("a figure's rows are found by every stage behind it", () => {
    const on = (day: string) => dayDepts({ day, facts: [fact({ group: "MB", dept: "Pressing" }), fact({ group: "LV", dept: "Bending" })], lines: ["LV", "MB"], came: came({ papers: [{ line: "LV", stage: "Cutting", machine: "" }] }), waits: [], mtrTo: null, works: true })[0], cut = on("2026-12-28");
    expect([cut.cells.MB[0].rows, cut.cells.LV[0].rows]).toEqual([{ stage: "Pressing,Bending", q: "press" }, { stage: "Cutting,Bending", q: "" }]);
    // from 29-12 on a panel's bending has its own papers (ADR 0151): its cutting's say nothing of it
    expect(cut.cells.LV[0].state).toBe("made");
    expect(on("2026-12-29").cells.LV[0]).toMatchObject({ rows: { stage: "Bending", q: "" }, state: "nowork" });
  });
  it("a share opens its components, the furthest under its target first, one with no target last (#1333)", () => {
    const { parts } = of([fact({ component: "Fins", units: 8, target: null }), fact({}), fact({ component: "Core", units: 3 }), fact({ component: "Cable Box", units: null, pieces: 0 })], came()).cells.TR[0];
    expect(parts.map((p) => [p.name, p.units, p.target])).toEqual([["Core", 3, 30], ["Tank", 15, 30], ["Fins", 8, null]]);
    expect(deptTitle(parts)).toBe("Core is the furthest under its target");
  });
  it("a department counted in pieces shows the components with pieces, never as units (ADR 0129)", () => {
    const { parts } = of([fact({ units: null, pieces: 90, target: 300 }), fact({ component: "Core", units: null, pieces: 0, target: 300 })], came()).cells.TR[0];
    expect(parts).toEqual([{ name: "Tank", units: null, pieces: 90, target: 300 }]);
  });
  it("says what the components came to", () => {
    const p = (name: string, units: number | null, target: number | null = 30) => ({ name, units, pieces: 9, target });
    expect(deptTitle([p("Core", 0), p("Tank", 15)])).toBe("No whole core");
    expect(deptTitle([p("Core", 0), p("Tank", 0)])).toBe("No whole unit of any component");
    expect(deptTitle([p("Core", 30), p("Tank", 40)])).toBe("Every component met its target");
    expect(deptTitle([p("Case", null)])).toBe("What each component made");
  });
});

describe("outside the orders, by what was made", () => {
  const r = (id: number, more: Partial<OutsideRow>): OutsideRow => ({ id, day: DAY, shift: "Day", line: "MB", stage: "Cutting", machine: "GF", what: "Hinge cover", unit: "X", kind: "beyond", n: 10, sheets: false, mo: "", note: "", recording: null, ...more });
  it("adds one kind, line and unit together only", () => {
    const got = outsideGroups([r(1, {}), r(2, { day: DAYS[0], n: 5, machine: "Blanking" }), r(3, { kind: "repair" }), r(4, { sheets: true, kind: "other" }), r(5, { line: "LV" })]);
    expect(got.map((g) => [g.kind, g.line, g.n, g.rows.length])).toEqual([["beyond", "MB", 15, 2], ["beyond", "LV", 10, 1], ["repair", "MB", 10, 1], ["other", "MB", 10, 1]]);
    expect(got[0]).toMatchObject({ machines: ["GF", "Blanking"], days: [DAYS[0], DAY] });
  });
});
