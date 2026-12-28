import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG, LOG_COLS, cutProgramsOf, orderPartsOf, type Cell, type TrackInputs, type TrackOutput } from ".";
import { readInputsFile, takeLock } from "../numberLock";
import { COMPARED, type ProgramRow } from "../../domain/rules/cuttingPrograms";
import { isoDay } from "./dates";
import { cutProjectsOf } from "../cutPrograms";

// ADR 0150 on the repo fixture: a panel project whose two orders have no cutting yet, given a list of eleven programs.
// line n/a: TR and MB (their papers write parts, no project of theirs has a program list)
const base = readInputsFile(fileURLToPath(new URL("../../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const RD = base.rd as number, FG = "FG-SUA-AQ-AD-000001", FIRST = "SF01/MO/11024-002", SECOND = "SF01/MO/11024-025", OTHER = "FG-SUSA-8567023";
const NAMES: [string, string, string][] = [
  ["1.5T SHEET-001", "1.5T sheet", "Punch 3"], ["1.5T SHEET-002", "1.5T sheet", "Punch 3"], ["LEFT PILLAR-001", "Left pillar", "Punch 1"], ["RIGHT PILLAR-002", "Right pillar", "Punch 2"],
  ["LEFT DOOR-003", "Left door", "Punch 1"], ["RIGHT DOOR-004", "Right door", "Punch 2"], ["CANOPY-005", "Canopy", "Punch 2"], ["BOTTOM BACK-006", "Bottom back", "Punch 2"],
  ["TOP BACK-007", "Top back, Top plate", "Punch 2"], ["BASE PLATE-008", "Base plate", "Punch 1"], ["MOUNTING PAN-009", "Mounting pan", "Punch 1"],
];
const listFrom = (fromDay: string): ProgramRow[] => NAMES.map(([name, also, machine], i) => ({ fg: FG, no: i + 1, name, also, machine, thickness: i < 2 ? 1.5 : 2, minutes: 15, fromDay }));
const cut = (f: Partial<Record<keyof typeof LOG_COLS, Cell>>): Cell[] => { const r: Cell[] = Array(11).fill(""); for (const [k, v] of Object.entries({ date: RD, shift: "Night", stage: "Cutting", mo: SECOND, ...f })) r[LOG_COLS[k as keyof typeof LOG_COLS]] = v as Cell; return r; };
const withRuns = (rows: Cell[][], fromDay = isoDay(RD - 1)): TrackInputs => ({ ...base, settings: { ...base.settings, programs: listFrom(fromDay) }, log: [...base.log, ...rows] });
const run = (inp: TrackInputs) => ENG.computeAll(structuredClone(inp));
const n = base.log.length;
const cutOf = (out: TrackOutput, mo: string) => Object.fromEntries(orderPartsOf(out).find((b) => b.mo === mo)!.components.map((c) => { const s = c.stages.find((x) => x.stage === "Cutting")!; return [c.component, [s.done, s.madeDay, s.madeNight]]; }));

/** The night's papers as they came: 13 thin sheets with no number, and seven names. */
const NIGHT: [string, number][] = [["Left pillar", 10], ["Left door", 10], ["Canopy", 8], ["Right door", 3], ["Bottom back", 10], ["Top plate", 10], ["1.5T sheet", 13]];
const night = NIGHT.map(([part, qty]) => cut({ part, qty }));
const rest = (qty: number, f: Parameters<typeof cut>[0] = {}) => ["Right pillar", "Base plate", "Mounting pan"].map((part) => cut({ part, qty, ...f }));

describe("ADR 0150: a panel project's cut units come from its cutting programs", () => {
  it("programs never run: no whole unit, and the next one lacks them by name", () => {
    const out = run(withRuns(night)), [p] = cutProgramsOf(out);
    expect(p).toMatchObject({ fg: FG, line: "USS", units: 0, mos: [FIRST, SECOND], days: [{ day: RD, units: 0, said: null }] });
    expect(p.programs.map((x) => x.runs)).toEqual([7, 6, 10, 0, 10, 3, 8, 10, 10, 0, 0]);
    expect(p.programs.filter((x) => x.lacking).map((x) => x.name)).toEqual(["RIGHT PILLAR-002", "BASE PLATE-008", "MOUNTING PAN-009"]);
    expect(cutOf(out, SECOND)).toEqual({ ENCLOSURE: [0, 0, 0], "SKID BASE": [0, 0, 0] });
    expect(out.logIJ[n]).toEqual(["✓", "USS", "unit not complete yet: a program of it has not run"]);
  });
  it("the program run least gives the units, on every component cut, on the order the papers name", () => {
    const out = run(withRuns([...night, ...rest(3)]));
    expect(cutProgramsOf(out)[0]).toMatchObject({ units: 3 });
    expect(cutProgramsOf(out)[0].programs.filter((x) => x.lacking).map((x) => x.name)).toEqual(["RIGHT PILLAR-002", "RIGHT DOOR-004", "BASE PLATE-008", "MOUNTING PAN-009"]);
    expect(cutOf(out, SECOND)).toEqual({ ENCLOSURE: [3, 0, 3], "SKID BASE": [3, 0, 3] });
    expect(cutOf(out, FIRST)).toEqual({ ENCLOSURE: [0, 0, 0], "SKID BASE": [0, 0, 0] });
    expect(out.logIJ[n][2]).toBe(`${SECOND} ×3 units`);
  });
  it("a unit counts in the shift its last program ran; the day before keeps what it had", () => {
    const early = night.map((r) => { const c = [...r]; c[LOG_COLS.date] = RD - 1; return c; }), rows = [...early, ...rest(2, { shift: "Day" }), ...rest(1)];
    const out = run(withRuns(rows));
    expect(cutOf(out, SECOND).ENCLOSURE).toEqual([3, 2, 1]);
    expect(cutProgramsOf(out)[0].days).toEqual([{ day: RD - 1, units: 0, said: null }, { day: RD, units: 3, said: null }]);
    expect(cutProgramsOf(run({ ...withRuns(rows), rd: RD - 1 }))[0]).toMatchObject({ units: 0 });
  });
  it("runs that name no order go to the project's orders, the oldest first", () => {
    const out = run(withRuns([...night, ...rest(3)].map((r) => { const c = [...r]; c[LOG_COLS.mo] = ""; c[LOG_COLS.fg] = FG; return c; })));
    expect([cutOf(out, FIRST).ENCLOSURE[0], cutOf(out, SECOND).ENCLOSURE[0]]).toEqual([3, 0]);
  });
  it("whole units a paper writes for the project are kept and compared, never counted beside the runs", () => {
    const said = [cut({ part: "ENCLOSURE", qty: 5 }), cut({ part: "SKID BASE", qty: 5 })], out = run(withRuns([...night, ...rest(3), ...said]));
    expect(cutOf(out, SECOND).ENCLOSURE[0]).toBe(3);
    expect(out.logIJ[n + 10][0]).toBe(COMPARED);
    expect(cutProgramsOf(out)[0].days).toEqual([{ day: RD, units: 3, said: 5 }]);
  });
  it("before the list's first day nothing changes: whole units count, a program's name is a name off the plan", () => {
    const rows = [cut({ part: "ENCLOSURE", qty: 5, date: RD - 1 }), cut({ part: "Left door", qty: 4, date: RD - 1 })];
    const out = run(withRuns(rows, isoDay(RD)));
    expect(cutOf(out, SECOND).ENCLOSURE[0]).toBe(5);
    expect(out.logIJ[n + 1][0]).toMatch(/not a plan part/);
    expect(cutProgramsOf(out)[0]).toMatchObject({ units: 0, days: [] });
    expect(cutProgramsOf(run({ ...withRuns(rows, isoDay(RD)), rd: RD - 1 }))).toEqual([]);
  });
  it("another project's rows, and the other stages of this one, read as before", () => {
    const rows = [cut({ part: "ENCLOSURE", qty: 2, mo: "", fg: OTHER }), cut({ part: "ENCLOSURE", qty: 1, stage: "Welding" })];
    const out = run(withRuns(rows));
    expect([out.logIJ[n][0], out.logIJ[n + 1][0]]).toEqual(["✓", "✓"]);
  });
  it("runs past what the orders need are said, not hidden", () => {
    const all = NAMES.map(([part]) => cut({ part, qty: 50 }));
    const out = run(withRuns(all));
    expect(cutOf(out, FIRST).ENCLOSURE[0] + cutOf(out, SECOND).ENCLOSURE[0]).toBe(45);
    expect(out.logIJ[n][0]).toContain("5 units not placed");
    expect(cutProgramsOf(out)[0]).toMatchObject({ units: 50, over: 5 });
    expect(cutProjectsOf(cutProgramsOf(out), orderPartsOf(out))[0].needed).toBe(45);
  });
  it("two orders in one shift: each has the units its own runs make; what they complete only together goes on the last named", () => {
    const every = (qty: number, mo: string) => NAMES.map(([part]) => cut({ part, qty, mo }));
    for (const rows of [[...every(3, FIRST), ...every(2, SECOND)], [...every(2, SECOND), ...every(3, FIRST)]]) {
      const out = run(withRuns(rows));
      expect([cutOf(out, FIRST).ENCLOSURE, cutOf(out, SECOND)["SKID BASE"]]).toEqual([[3, 0, 3], [2, 0, 2]]);
      expect(cutProgramsOf(out)[0]).toMatchObject({ units: 5, over: 0 });
    }
    const half = [...every(3, FIRST).slice(0, 6), ...every(3, SECOND).slice(6)], out = run(withRuns(half));
    expect([cutOf(out, FIRST).ENCLOSURE[0], cutOf(out, SECOND).ENCLOSURE[0]]).toEqual([0, 3]);
    expect(out.logIJ[n][2]).toBe(`${SECOND} ×3 units`);
  });
  it("an order's programs run over several shifts, another order's between them: each has its own units", () => {
    const at = (names: typeof NAMES, mo: string, date: number, shift: string) => names.map(([part]) => cut({ part, qty: 3, mo, date, shift }));
    const [a, ...others] = NAMES.map((x) => [x]), rest = others.flat();
    const out = run(withRuns([...at(a, FIRST, RD - 1, "Day"), ...at(rest, SECOND, RD - 1, "Night"), ...at(rest, FIRST, RD, "Day"), ...at(a, SECOND, RD, "Night")], isoDay(RD - 1)));
    expect([cutOf(out, FIRST).ENCLOSURE[0], cutOf(out, SECOND).ENCLOSURE[0], cutProgramsOf(out)[0].units, cutProgramsOf(out)[0].over]).toEqual([3, 3, 6, 0]);
  });
  it("an older day knows no run after it: nothing is over the orders yet", () => {
    const every = (qty: number, date: number) => NAMES.map(([part]) => cut({ part, qty, date })), rows = withRuns([...every(3, RD - 1), ...every(50, RD)]);
    expect(cutProgramsOf(run({ ...rows, rd: RD - 1 }))[0]).toMatchObject({ units: 3, over: 0 });
    expect(cutProgramsOf(run(rows))[0].over).toBeGreaterThan(0);
  });
  it("rows by Parts # are pieces: kept, on no figure and in no comparison", () => {
    const out = run(withRuns([...night, ...rest(1), cut({ part: "ENCLOSURE", partsNo: "1, 2", qty: 20 })]));
    expect(out.logIJ[n + 10][0]).toBe(COMPARED);
    expect(cutProgramsOf(out)[0].days).toEqual([{ day: RD, units: 1, said: null }]);
  });
  it("a project written with other separators is the same project, its state too", () => {
    const list = listFrom(isoDay(RD - 1)).map((p) => ({ ...p, fg: "fg sua aq ad 000001" })), out = run({ ...withRuns([...night, ...rest(3)]), settings: { ...base.settings, programs: list } });
    expect(cutProgramsOf(out)[0]).toMatchObject({ fg: FG, units: 3 });
    expect(cutProgramsOf(out)[0].written).toContain("Top plate");
  });
  it("a list with no paper of it moves no figure", () => {
    const only = (inp: TrackInputs) => takeLock({ ...inp, log: inp.log.filter((r) => Number(r[0]) >= RD) });
    expect(only(withRuns([]))).toEqual(only(base));
  }, 30_000); // every figure twice over: 3 s here, past the 5 s a test is given on the slower machine of GitHub
});
