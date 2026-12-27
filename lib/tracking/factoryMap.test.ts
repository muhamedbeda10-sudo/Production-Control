import { describe, expect, it } from "vitest";
import { factoryMap, mapTitle, platesOf, type StationLoad } from "./factoryMap";
import { readyKey, stationQueues, type QueueStep } from "./planRoads";

const q = (line: QueueStep["line"], component: string, stage: string, waiting: number, daysToClear: number | null, paperDays: number): QueueStep => ({ line, component, stage, waiting, daysToClear, paperDays, ofDays: 10 });
const load = (station: StationLoad["station"], ready: number, part = "Tank"): StationLoad => ({ station, ready, top: ready ? { part, units: ready } : null });
const mapOf = (lines: { line: QueueStep["line"]; loads: StationLoad[] }[], steps: QueueStep[]) =>
  factoryMap(lines, stationQueues(steps, lines.map((l) => l.line), new Map(lines.flatMap((l) => l.loads.map((x) => [readyKey(l.line, x.station), x.ready] as const)))));

describe("the map of the factory (R023, made-up units)", () => {
  const TR = { line: "TR" as const, loads: [load("Cut", 30, "Mono Box"), load("Welding", 4), load("ShotBlast", 12, "Core"), load("Painting", 5), load("Delivered", 9)] };
  const map = mapOf([TR, { line: "LV", loads: [load("Cut", 0), load("Bending", 6, "Case"), load("Welding", 0), load("Painting", 8, "Case")] }], [
    q("TR", "Tank", "Welding", 4, 0.8, 10), q("TR", "Core", "Painting", 17, 26, 5), q("TR", "Tank", "Delivery", 9, 7.5, 9), q("LV", "ENCLOSURE", "Bending", 6, null, 3), q("LV", "ENCLOSURE", "Painting", 8, 11, 7),
  ]);
  it("a transformer's stations in order: bending says it is written with cutting, blasting and painting are one", () => {
    expect(map[0].stops.map((s) => [s.name, s.state, s.days, s.length, s.what, s.sure])).toEqual([
      ["Cutting", "cut", null, null, "30 mono boxes", "still to cut"], ["Bending", "with", null, null, "", "written with cutting"], ["Welding", "days", 0.8, "short", "4 tanks", "papers on 10 of 10 days"],
      ["Blasting, painting", "days", 26, "long", "17 cores", "roughly, papers on 5 of 10 days"], ["Delivery", "days", 7.5, "growing", "9 tanks", "papers on 9 of 10 days"],
    ]);
    expect(map[0].stops[3].station).toBe("ShotBlast");
  });
  it("too few papers give the units and no days; nothing waiting says so", () => {
    expect(map[1].stops.map((s) => [s.state, s.what, s.sure])).toEqual([["clear", "", "all cut"], ["few", "6 cases", "too few papers, 3 of 10 days"], ["clear", "", "nothing waits"], ["days", "8 cases", "papers on 7 of 10 days"]]);
  });
  it("work the facts have no queue for is not said to be clear", () => {
    expect(mapOf([{ line: "MB", loads: [load("Pressing", 7, "Cover")] }], [])[0].stops[0]).toMatchObject({ state: "few", what: "7 covers", sure: "no papers to say how long" });
  });
  it("names where work piles up, the station of most lines first", () => {
    expect(mapTitle(map)).toBe("Painting is where work piles up");
    expect(mapTitle(mapOf([TR, { line: "MB", loads: [load("Bending", 9), load("Painting", 9)] }], [q("TR", "Tank", "Painting", 5, 12, 9), q("MB", "BODY", "Painting", 9, 27, 9), q("MB", "BODY", "Bending", 9, 48, 9)]))).toBe("Painting and bending are where work piles up");
    expect(mapTitle(mapOf([TR, { line: "MB", loads: [load("Bending", 9)] }], [q("MB", "BODY", "Bending", 9, 48, 9), q("TR", "Tank", "Welding", 4, 1, 9)]))).toBe("Bending is where work piles up, on the meter boxes");
    expect(mapTitle(mapOf([TR], [q("TR", "Tank", "Welding", 4, 1, 9)]))).toBe("No station has more than 10 days of work waiting");
    expect(mapTitle(mapOf([TR], []))).toBe("Too few papers to say where work piles up");
    expect(mapTitle(mapOf([{ line: "LV", loads: [load("Painting", 0)] }], []))).toBe("Nothing waits between the stations");
  });
  it("a plate is about four days, one at least where work waits, and the tallest pile stops", () => {
    expect([null, 0, 0.8, 4.2, 7.5, 48.2, 400].map((x) => platesOf(x))).toEqual([0, 0, 1, 1, 2, 12, 14]);
  });
});
