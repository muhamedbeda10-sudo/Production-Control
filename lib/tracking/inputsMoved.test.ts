import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, LOG_COLS, type TrackInputs } from "./engine";
import { movedBetween, movedFrom } from "./inputsMoved";

const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
const [newest, before] = ENG.logDays(inp);
const paper = (day: number) => { const r = [...inp.log.find((x) => x[LOG_COLS.date] === newest)!]; r[LOG_COLS.date] = day; return r; };
const withLog = (log: TrackInputs["log"]): TrackInputs => ({ ...inp, log });

describe("from which day a change of the inputs moves the figures", () => {
  it("new papers move their own day on, the earliest of them", () => {
    expect(movedFrom(inp, withLog([...inp.log, paper(newest), paper(before)]))).toBe(before);
    expect(movedFrom(inp, { ...inp, log: [...inp.log] })).toBe(Infinity);
  });
  it("a voided row moves the day it stood on, a row moved to another day the earlier of the two", () => {
    const i = inp.log.findIndex((r) => r[LOG_COLS.date] === before), log = [...inp.log];
    log[i] = log[i].map(() => "");
    expect(movedFrom(inp, withLog(log))).toBe(before);
    log[i] = paper(newest);
    expect(movedFrom(inp, withLog(log))).toBe(before);
  });
  it("a plan, a parts map, a setting or a row with no day may move any day; a delay note moves none", () => {
    expect(movedFrom(inp, { ...inp, plans: { ...inp.plans, TX: inp.plans.TX.slice(1) } })).toBe(-Infinity);
    expect(movedFrom(inp, { ...inp, pmap: inp.pmap.slice(1) })).toBe(-Infinity);
    expect(movedFrom(inp, { ...inp, settings: { ...inp.settings, offDays: "0000000" } })).toBe(-Infinity);
    expect(movedFrom(inp, withLog([...inp.log, paper(newest).map(() => "x")]))).toBe(-Infinity);
    expect(movedFrom(inp, { ...inp, mof: [] })).toBe(Infinity);
  });
  it("several changes: the earliest day of the chain, any day when one is not known", () => {
    const moves = [{ from: 1, at: 2, day: 50 }, { from: 2, at: 5, day: 40 }, { from: 5, at: 6, day: Infinity }];
    expect(movedBetween(moves, 1, 6)).toBe(40);
    expect(movedBetween(moves, 5, 6)).toBe(Infinity);
    expect(movedBetween(moves, 6, 6)).toBe(Infinity);
    expect(movedBetween(moves, 3, 6)).toBe(-Infinity);
    expect(movedBetween(moves, 1, 7)).toBe(-Infinity);
  });
});
