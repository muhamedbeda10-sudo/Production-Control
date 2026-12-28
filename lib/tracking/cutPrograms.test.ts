import { describe, expect, it } from "vitest";
import type { CutPrograms, OrderParts } from "./engine";
import { cutProjectsOf, programNote, programsDiffer, programsMoved, programsSay, projectsOfMos } from "./cutPrograms";

const prog = (no: number, runs: number, lacking: boolean) => ({ no, name: `P${no}`, thickness: 2, minutes: 14, machine: "Punch 1", runs, lacking });
const run = (x: Partial<CutPrograms> = {}): CutPrograms => ({ fg: "FG-1", line: "USS", from: "2026-12-27", units: 3, mos: ["1-1", "1-2"], programs: [prog(1, 10, false), prog(2, 3, true)], days: [{ day: 46383, units: 3, said: null }], ...x });
const block = (mo: string, plan: number, done: number) => ({ mo, components: ["ENCLOSURE", "SKID BASE"].map((component) => ({ component, stages: [{ stage: "Cutting", plan, done }] })) }) as unknown as OrderParts;

describe("ADR 0150: a project's cutting programs as they are read", () => {
  it("the runs its orders need: what they still ask at Cutting and the units its programs cut, a unit once", () => {
    const [p] = cutProjectsOf([run()], [block("1-1", 20, 5), block("1-2", 10, 0), block("9", 7, 0)]);
    expect(p).toMatchObject({ needed: 28, said: null, days: [{ day: "2026-12-27" }] });
    expect(cutProjectsOf([run()], [])[0].needed).toBeNull();
    expect(projectsOfMos([p], ["1-2"])).toHaveLength(1);
    expect(projectsOfMos([p], ["9"])).toEqual([]);
  });
  it("says the units and what the next one waits for", () => {
    const [p] = cutProjectsOf([run()], []), at = (programs: CutPrograms["programs"], units: number) => programsSay(cutProjectsOf([run({ programs, units })], [])[0]);
    expect(programsSay(p)).toBe("3 units cut. The next one waits for P2");
    expect(at([prog(1, 0, true), prog(2, 4, false), prog(3, 0, true)], 0)).toBe("No whole unit cut yet. The next one waits for P1 and P3");
    expect(at([prog(1, 2, true), prog(2, 2, true)], 2)).toBe("2 units cut. The next one waits for every program");
    expect(at([prog(1, 0, true)], 0)).toBe("No program of it ran yet");
    expect(programNote(p.programs[1])).toBe("the next unit waits for it, Punch 1, 2 mm, 14 min a run");
  });
  it("the message's units are said only where they differ from the programs'", () => {
    const at = (said: number | null) => programsDiffer(cutProjectsOf([run({ days: [{ day: 46383, units: 3, said }] })], [])[0]);
    expect([at(null), at(3)]).toEqual([null, null]);
    expect(at(5)).toContain("say 5 units, the programs make 3 units");
  });
  it("a paper's card: the projects whose runs move, and no other", () => {
    const was = cutProjectsOf([run({ units: 0, programs: [prog(1, 10, false), prog(2, 0, true)] })], []), now = cutProjectsOf([run()], []);
    expect(programsMoved(was, now)).toEqual([{ fg: "FG-1", before: "0 units", after: "3 units cut. The next one waits for P2" }]);
    expect(programsMoved(now, now)).toEqual([]);
  });
});
