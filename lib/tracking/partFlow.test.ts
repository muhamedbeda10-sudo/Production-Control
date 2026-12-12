import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, orderPartsOf, type Cell, type TrackInputs, type TrackOutput } from "./engine";
import { LOG_COLS, partsMapLines } from "./engine/inputs/tables";
import { eq, isNum } from "./engine/values";
import { moKey } from "./engine/inputs/text";
import { STAGE_ORDER } from "./engine/layout";
import type { OrderParts, OrderPartsStage } from "./engine/types";
import { blocksOfBom, partsOfBom } from "./orderParts";
import { screenLineOf } from "@/lib/domain/lines";

// The part-based recording flow end to end, on all three lines (ADR 0015, 0026; Beda 12-12): a paper writes the pieces a
// MACHINE made of some parts (Parts #); the pieces of a part add up over machines, shifts and days; a component counts
// as a whole unit at its stage only once every key part has its pieces; until then the Parts window (and Trace's Parts
// tab) shows what is done, what is left and which part holds the next unit back, for the MO and for its whole BoM.

const base = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
const RD = base.rd as number;
const run = (inp: TrackInputs) => ENG.computeAll(structuredClone(inp));
const baseOut = run(base);

const record = (f: Partial<Record<keyof typeof LOG_COLS, Cell>>): Cell[] => {
  const row: Cell[] = Array(Object.keys(LOG_COLS).length).fill("");
  for (const [k, v] of Object.entries(f)) row[LOG_COLS[k as keyof typeof LOG_COLS]] = v as Cell;
  return row;
};

type Key = { no: number; perUnit: number };
type At = { block: OrderParts; fg: Cell; comp: string; stage: OrderPartsStage; keys: Key[]; n: number };
const PMAP = partsMapLines(base.pmap);
/** The key parts of a model's component in the Parts Map: a TX MO reads its BoM's map, USS panels and meter boxes their
 *  line's one map ('USS', 'MB'). */
const labelOf = new Map(baseOut.result.orders.map((o) => [moKey(o.mo), String(o.lineLabel)]));
function keyParts(block: OrderParts, comp: string): Key[] {
  const model = block.line === "TX" ? block.bom : labelOf.get(moKey(block.mo)) ?? ""; // USS / PSS / MB (PSS has no map yet, ADR 0015)
  return PMAP.filter((r) => eq(r.model ?? "", model) && eq(r.component ?? "", comp) && isNum(r.partNo) && eq(r.key ?? "", "Yes"))
    .map((r) => ({ no: Number(r.partNo), perUnit: isNum(r.pcs) && r.pcs > 0 ? r.pcs : 1 }));
}
const stageOf = (out: TrackOutput, at: At): OrderPartsStage =>
  orderPartsOf(out).find((b) => b.key === at.block.key)!.components.find((c) => c.component === at.comp)!.stages.find((s) => s.stage === at.stage.stage)!;

/** An open MO x component x stage of the line recorded by Parts #: two or more key parts, room for a unit or two, no loose
 *  pieces of its own yet, no later stage ahead of it (a later stage's floor would hide the units, ADR 0025). */
function openStage(line: "TR" | "LV" | "MB"): At | undefined {
  const fgOf = new Map(baseOut.result.orders.map((o) => [moKey(o.mo), o.fgCode]));
  for (const block of orderPartsOf(baseOut).filter((b) => screenLineOf(b.line) === line && b.mo)) {
    for (const c of block.components) {
      for (const s of c.stages.filter((x) => ["Cutting", "Welding", "Painting"].includes(x.stage))) {
        const keys = keyParts(block, c.component);
        if (keys.length < 2 || s.plan - s.done < 1) continue;
        if (s.parts.some((p) => p.done !== s.done * p.perUnit)) continue; // loose pieces already there
        const later = c.stages.filter((x) => x.stage && STAGE_ORDER.indexOf(x.stage) > STAGE_ORDER.indexOf(s.stage));
        if (later.some((x) => x.done > 0)) continue;
        const fg = fgOf.get(moKey(block.mo));
        if (fg) return { block, fg, comp: c.component, stage: s, keys, n: Math.min(2, s.plan - s.done) }; // n whole units the test makes
      }
    }
  }
  return undefined;
}

describe("recording by machine and part makes whole units (all three lines)", () => {
  for (const line of ["TR", "LV", "MB"] as const) {
    it(`${line}: pieces of each part add up over machines and shifts; the unit counts once its last key part is in`, () => {
      const at = openStage(line);
      expect(at, `an open ${line} MO with two key parts recorded by Parts #`).toBeDefined();
      if (!at) return;
      const keys = at.keys, N = at.n;
      const [last, ...rest] = [...keys].reverse();
      const paper = (p: (typeof keys)[number], qty: number, day: number, shift: string, machine: string) =>
        record({ date: day, shift, stage: at.stage.stage, machine, fg: at.fg, part: at.comp, qty, partsNo: p.no, mo: at.block.mo });
      // every key part but the last: half its pieces on one machine the day before, the other half on another machine
      const first = rest.flatMap((p) => [paper(p, p.perUnit * N - Math.floor(p.perUnit * N / 2), RD - 1, "Night", "M-1"), paper(p, Math.floor(p.perUnit * N / 2), RD, "Day", "M-2")]);
      const partial = run({ ...base, log: [...base.log, ...first] });
      const sp = stageOf(partial, at);
      expect(sp.done).toBe(at.stage.done); // no unit yet: the last key part has no piece
      const lp = sp.parts.find((p) => p.no === last.no)!;
      expect(lp.missing).toBe(true); // the part that holds the unit back
      expect(lp.next).toBe(last.perUnit); // its pieces short for the next unit
      for (const p of sp.parts.filter((x) => rest.some((r) => r.no === x.no))) {
        expect(p.done).toBe(at.stage.done * p.perUnit + p.perUnit * N); // both machines' pieces summed
        expect(p.missing).toBe(false);
      }
      for (let k = 0; k < first.length; k++) expect(partial.result.logChecks[base.log.length + k].placed).toMatch(/unit not complete yet/);
      // the BoM's window (Plan Tracker BoM menu, Trace by BoM) pools its MOs: the same part is short there too
      const all = orderPartsOf(partial);
      const rows = all.filter((b) => b.mo).map((b) => ({ mo: b.mo, bom: b.fgBom }));
      const bomStage = partsOfBom(at.block.fgBom, blocksOfBom(all, line, at.block.fgBom, rows))!
        .components.find((c) => c.component === at.comp)!.stages.find((s) => s.stage === at.stage.stage)!;
      expect(bomStage.parts.find((p) => p.no === last.no)?.next).toBeGreaterThan(0);
      expect(bomStage.parts.find((p) => p.no === rest[0].no)!.done).toBeGreaterThanOrEqual(rest[0].perUnit * N);

      // the last key part, on a third machine: the N units are made and counted on the MO at that stage
      const done = run({ ...base, log: [...base.log, ...first, paper(last, last.perUnit * N, RD, "Night", "M-3")] });
      const sd = stageOf(done, at);
      expect(sd.done).toBe(at.stage.done + N);
      expect(sd.left).toBe(at.stage.left - N);
      expect(sd.parts.every((p) => !p.missing)).toBe(true);
      expect(done.result.logChecks[base.log.length + first.length].placements.some((x) => x.units === N || x.units === null)).toBe(true);
    }, 60_000);

    for (const first of [false, true]) it(`${line}: ADR 0050: a paper with no MO${first ? ", recorded first," : ""} completes the units an MO's own papers started`, () => {
      const at = openStage(line);
      if (!at) return;
      const N = at.n, [last, ...rest] = [...at.keys].reverse();
      const paper = (p: Key, qty: number, mo: string, day: number, shift: string) =>
        record({ date: day, shift, stage: at.stage.stage, machine: "M-1", fg: at.fg, part: at.comp, qty, partsNo: p.no, mo, bom: at.block.line === "TX" ? at.block.bom : "" });
      const own = rest.map((p) => paper(p, p.perUnit * N, at.block.mo, RD, "Day"));
      // the last key part on a paper that names no MO (twice what the MO is short: the rest stays the BoM's pieces),
      // recorded after the MO's own papers, or the night before them
      const loose = first ? paper(last, last.perUnit * N * 2, "", RD - 1, "Night") : paper(last, last.perUnit * N * 2, "", RD, "Day");
      const out = run({ ...base, log: [...base.log, ...own, loose] });
      const s = stageOf(out, at);
      expect(s.done).toBe(at.stage.done + N);
      if (s.done < s.plan) expect(s.parts.find((p) => p.no === last.no)!.done).toBeGreaterThanOrEqual((at.stage.done + N) * last.perUnit); // and the loose rest, as the BoM gives it
      // the unit is placed with the papers of the shift it was completed in (the last piece), as for an MO's own papers
      expect(out.result.logChecks[base.log.length + (first ? 0 : own.length)].placements.some((x) => moKey(x.mo) === moKey(at.block.mo))).toBe(true);
    }, 60_000);
  }
});
