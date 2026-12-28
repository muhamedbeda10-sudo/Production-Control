// The engine's work as jobs (ADR 0138): what a run of a day is asked for, worked out from the inputs alone, so the same
// code answers on a worker thread (scripts/engine-worker.ts) or in the server's own (lib/server/enginePool.ts). Pure.
import { createHash } from "node:crypto";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { SHIFTS } from "./days";
import { dashView } from "./dashboard";
import { receivedKey } from "./deliveryKpis";
import { ENG, orderPartsOf, packRun, type Cell, type PackedRun, type TrackInputs, type TrackOutput } from "./engine";
import { factsOf, shiftFactsOf, type DayFacts, type ShiftFacts } from "./facts";

/** What a past day's own run gives the figures read day by day: each line's units made on the day (Today's trend, #782),
 *  each line's units done to date (its pace) and each TR MO component's finished units, painted or delivered, whichever
 *  is more (the delivery KPIs' oven days, as the weekly sheet's delay rule reads it, #628). */
export interface DayFigures { made: Partial<Record<ProductLine, number>>; done: Partial<Record<ProductLine, number>>; finished: Map<string, number> }

/** Each line's units done to date on a run's orders. */
export function doneByLine(out: TrackOutput): Partial<Record<ProductLine, number>> {
  const done: Partial<Record<ProductLine, number>> = {};
  for (const o of out.result.orders) { const line = screenLineOf(o.tab); if (line) done[line] = (done[line] ?? 0) + (Number(o.done) || 0); }
  return done;
}

export function figuresOfRun(out: TrackOutput, rd: number): DayFigures {
  const finished = new Map<string, number>();
  for (const b of orderPartsOf(out)) {
    if (b.line !== "TX") continue;
    for (const c of b.components) {
      const fin = c.stages.filter((x) => x.stage === "Delivery" || x.stage === "Painting");
      const k = receivedKey(rd, b.mo, c.component);
      if (fin.length && !finished.has(k)) finished.set(k, Math.max(...fin.map((x) => x.done)));
    }
  }
  return { made: Object.fromEntries(dashView(out, null).lines.map((l) => [screenLineOf(l.key), l.madeToday])), done: doneByLine(out), finished };
}

const hashOf = (f: unknown) => createHash("sha1").update(JSON.stringify(f)).digest("base64");
/** The fingerprint of each table a day's facts fill: the same means the same rows, so a write touches only the tables
 *  that moved (#1187, #1420). */
export type FactHashes = Record<string, string>;
const hashesOf = (tables: object): FactHashes => Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, hashOf(v)]));

/** The jobs: `run` = the run itself; the others make a day's run and give only what is read of it (a run is 5 MB). */
export interface EngineJobs {
  run: { ask: object; got: PackedRun };
  figures: { ask: { rd: number }; got: DayFigures };
  /** A day's whole-day facts (#974), `rowNos` = the stored row number of each Log row, and the day's figures with them. */
  facts: { ask: { rd: number; rowNos: number[] }; got: { facts: DayFacts; hashes: FactHashes; figures: DayFigures } };
  /** The day's Day and Night facts, a run of each shift (#1104). */
  shifts: { ask: { rd: number }; got: { shifts: ShiftFacts[]; hashes: FactHashes[] } };
}
export type EngineJobName = keyof EngineJobs;

const whole = (inp: TrackInputs, rd: number) => ENG.computeAll({ ...inp, rd, shift: SHIFTS[0].engine });
const JOBS: { [K in EngineJobName]: (inp: TrackInputs, ask: EngineJobs[K]["ask"]) => EngineJobs[K]["got"] } = {
  run: (inp) => packRun(ENG.computeAll(inp)),
  figures: (inp, { rd }) => figuresOfRun(whole(inp, rd), rd),
  facts: (inp, { rd, rowNos }) => {
    const out = whole(inp, rd), facts = factsOf(out, inp.log as Cell[][], rd, rowNos, inp.pmap);
    const { whole: { shift: _all, ...day }, ...rest } = facts;
    return { facts, hashes: { ...hashesOf(rest), ...hashesOf(Object.fromEntries(Object.entries(day).map(([k, v]) => [`day.${k}`, v]))) }, figures: figuresOfRun(out, rd) };
  },
  shifts: (inp, { rd }) => {
    const shifts = ([["Day", 1], ["Night", 2]] as const).map(([word, i]) => shiftFactsOf(ENG.computeAll({ ...inp, rd, shift: SHIFTS[i].engine }), word, inp.pmap));
    return { shifts, hashes: shifts.map(({ shift: _word, ...tables }) => hashesOf(tables)) };
  },
};

/** One job on the inputs given. */
export const runEngineJob = <K extends EngineJobName>(name: K, inp: TrackInputs, ask: EngineJobs[K]["ask"]): EngineJobs[K]["got"] => JOBS[name](inp, ask);
