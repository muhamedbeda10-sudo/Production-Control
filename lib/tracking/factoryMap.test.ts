import { describe, expect, it } from "vitest";
import { factoryMap, mapTitle, platesOf, queueAt, type QueueStep, type StationLoad } from "./factoryMap";

const q = (line: QueueStep["line"], component: string, stage: string, daysToClear: number | null, paperDays = 9): QueueStep => ({ line, component, stage, daysToClear, paperDays, ofDays: 10 });
const load = (station: StationLoad["station"], ...parts: [string, number][]): StationLoad => ({ station, ready: parts.reduce((n, p) => n + p[1], 0), parts: parts.map(([part, units]) => ({ part, units })).sort((a, b) => b.units - a.units) });
const says = (s: ReturnType<typeof factoryMap>[number]["stops"][number]) => [s.name, s.state, s.days, s.length, s.what, s.sure, s.unknown];

describe("the map of the factory (R023, made-up units)", () => {
  const TR = [load("Cut", ["Mono Box", 30], ["Tank", 12]), load("Welding", ["Tank", 4]), load("ShotBlast", ["Core Frame", 12], ["Tank", 1]), load("Painting", ["Tank", 5]), load("Delivered", ["Tank", 9])];
  const LV = [load("Cut"), load("Bending", ["Case", 6]), load("Welding"), load("Painting", ["Case", 8], ["Skid base", 3])];
  const steps = [q("TR", "Tank", "Welding", 0.8, 10), q("TR", "Core", "Painting", 26, 5), q("TR", "Tank", "Painting", 3), q("TR", "Tank", "Delivery", 7.5), q("LV", "ENCLOSURE", "Bending", null, 3), q("LV", "ENCLOSURE", "Painting", 11, 7)];
  const map = factoryMap([{ line: "TR", loads: TR }, { line: "LV", loads: LV }], steps);
  it("a transformer's stations in order: bending says it is written with cutting, blasting and painting are one", () => {
    expect(map[0].stops.map(says)).toEqual([
      ["Cutting", "cut", null, null, "42 components", "still to cut, 30 mono boxes the most", 0], ["Bending", "with", null, null, "", "written with cutting", 0], ["Welding", "days", 0.8, "short", "4 tanks", "papers on 10 of 10 days", 0],
      ["Blasting, painting", "days", 26, "long", "12 core frames", "roughly, papers on 5 of 10 days", 0], ["Delivery", "days", 7.5, "growing", "9 tanks", "papers on 9 of 10 days", 0],
    ]);
    expect(map[0].stops[3]).toMatchObject({ station: "ShotBlast", part: "Core Frame", ready: 18 });
  });
  it("the units are Orders' own, over blasting and painting, and a press opens where most of them wait", () => {
    const [stop] = factoryMap([{ line: "TR", loads: [load("ShotBlast", ["Arrester", 21]), load("Painting", ["Arrester", 29])] }], [q("TR", "Arrester Bracket", "Painting", 2.5)])[0].stops;
    expect(stop).toMatchObject({ station: "Painting", what: "50 arresters", days: 2.5 });
  });
  it("too few papers give the units and no days, a component beside a known one is counted, nothing waiting says so", () => {
    expect(map[1].stops.map(says)).toEqual([["Cutting", "clear", null, null, "", "all cut", 0], ["Bending", "few", null, null, "6 cases", "too few papers, 3 of 10 days", 0], ["Welding", "clear", null, null, "", "nothing waits", 0], ["Painting", "days", 11, "long", "8 cases", "papers on 7 of 10 days", 1]]);
  });
  it("a pressed part's queue is pressing's while most of it waits there, and is not given twice", () => {
    const bends = [q("MB", "BOTT", "Bending", 12), q("MB", "HNG COV", "Bending", 6)];
    const at = (press: number, bend: number) => factoryMap([{ line: "MB", loads: [load("Pressing", ["Bottom cover assy", press]), load("Bending", ["Bottom cover assy", bend], ["Hinge cover", 9])] }], bends)[0].stops.map((s) => [s.name, s.days, s.unknown]);
    expect(at(8, 2)).toEqual([["Pressing", 12, 0], ["Bending", 6, 1]]);
    expect(at(2, 8)).toEqual([["Pressing", null, 0], ["Bending", 12, 0]]);
    expect(queueAt(bends, "MB", "Pressing", "Bottom cover assy")?.daysToClear).toBe(12);
  });
  it("work the facts have no queue for is not said to be clear", () => {
    expect(factoryMap([{ line: "MB", loads: [load("Welding", ["Case", 7])] }], [])[0].stops[0]).toMatchObject({ state: "few", what: "7 cases", sure: "its days are not worked out" });
  });
  it("names where work piles up, the station of most lines first, and never says calm where it is not known", () => {
    const tr = { line: "TR" as const, loads: [load("Welding", ["Tank", 4]), load("Painting", ["Tank", 5])] }, mb = { line: "MB" as const, loads: [load("Bending", ["Case", 9]), load("Painting", ["Case", 9])] };
    const calm = q("TR", "Tank", "Welding", 1), title = (lines: Parameters<typeof factoryMap>[0], s: QueueStep[]) => mapTitle(factoryMap(lines, s));
    expect(mapTitle(map)).toBe("Painting is where work piles up");
    expect(title([tr, mb], [q("TR", "Tank", "Painting", 12), q("MB", "Case", "Painting", 27), q("MB", "Case", "Bending", 48)])).toBe("Painting and bending are where work piles up");
    expect(title([tr, mb], [calm, q("MB", "Case", "Bending", 48)])).toBe("Bending is where work piles up, on the meter boxes");
    expect(title([tr], [calm, q("TR", "Tank", "Painting", 2)])).toBe("No station has more than 10 days of work waiting");
    expect(title([tr], [calm, q("TR", "Tank", "Painting", null, 2)])).toBe("No station is known to have more than 10 days of work, and 1 holds parts whose days are not known");
    expect(title([tr], [])).toBe("Too few papers to say where work piles up");
    expect(title([{ line: "LV", loads: [load("Painting")] }], [])).toBe("Nothing waits between the stations");
  });
  it("a plate is about four days, one at least where work waits, and the tallest pile stops", () => {
    expect([null, 0, 0.8, 4.2, 7.5, 48.2, 400].map((x) => platesOf(x))).toEqual([0, 0, 1, 1, 2, 12, 14]);
  });
});
