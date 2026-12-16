// The Parts window (#390, #404): an MO's components, stages and parts to date, as the engine's Details tab lists them
// (`orderPartsOf`, beside the run's result), and a BoM's over all its MOs. Pure, server side (it reads the engine's MO
// key): picks an MO's blocks of one product line and sums a BoM's; the figures are the engine's, the next-unit marks of a
// BoM the shared rule's (lib/domain/rules/nextUnit.ts). The window's own sums: `orderPartsSummary.ts` (the browser loads it).
import type { OrderPart, OrderParts, OrderPartsComponent, OrderPartsOutside, OrderPartsStage } from "./engine/types";
import { moKey } from "./engine/inputs/text";
import { STAGE_ORDER } from "./engine/layout";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { nextUnitMarks } from "@/lib/domain/rules/nextUnit";
import { cellKey as lc } from "./cells";

/** The blocks of an MO on a line's plan (an MO planned on two months has a block per plan row), in the plan's order as the
 *  engine lists them; MOs matched as the engine matches them (`moKey`: case and spaces left out); none when the MO is not on that line's plan. */
export function partsOfMo(all: readonly OrderParts[], line: ProductLine, mo: string): OrderParts[] {
  const want = moKey(mo);
  return want ? all.filter((o) => screenLineOf(o.line) === line && moKey(o.mo) === want) : [];
}

/** The blocks of every MO of a BoM on a line's plan, the BoM read off the Plan Tracker's own rows (as its BoM groups are
 *  made; case and spaces left out), each MO once, in the rows' order. */
export function blocksOfBom(all: readonly OrderParts[], line: ProductLine, bom: string, rows: readonly { mo: string; bom: string }[]): OrderParts[] {
  const want = moKey(bom);
  if (!want) return [];
  const mos = new Set(rows.filter((r) => moKey(r.bom) === want).map((r) => moKey(r.mo)).filter(Boolean));
  return all.filter((o) => screenLineOf(o.line) === line && mos.has(moKey(o.mo)));
}

/** An MO's BoM as the Plan Tracker's rows give it (the way into its BoM's window); null when no row names one. */
export function bomOfMo(rows: readonly { mo: string; bom: string }[], mo: string): string | null {
  const want = moKey(mo);
  return (want && rows.find((r) => moKey(r.mo) === want && r.bom.trim())?.bom.trim()) || null;
}

/** A part pooled over a BoM's MOs: its sums, and the units made / planned of the MOs that list it. */
type PooledPart = { part: OrderPart; units: number; plan: number };
type Pool = { stage: OrderPartsStage; parts: Map<string, PooledPart> };
/** A stage's place in the engine's order; a component done at every stage ('') last. */
function stageRank(stage: string): number {
  if (!stage) return Infinity;
  const i = STAGE_ORDER.indexOf(stage);
  return i < 0 ? STAGE_ORDER.length : i;
}

/** A BoM over all its MOs' blocks (#404): each component x stage summed (plan, whole units, left), each part summed
 *  (needed, done, and left as each MO still needs it), and the next unit of the BoM's pieces pooled: the parts that hold
 *  it back and the pieces short, by the engine's own rule, each part over the MOs that list it (an MO's units capped at
 *  its plan, as the engine counts them). A part # with other pieces per unit in another MO is its own line. The MOs that
 *  finished a component at every stage stay on its "All stages done" line. Null when there are no blocks. */
export function partsOfBom(bom: string, blocks: readonly OrderParts[]): OrderParts | null {
  if (!blocks.length) return null;
  const comps = new Map<string, { component: string; stages: Map<string, Pool> }>();
  for (const b of blocks) for (const c of b.components) {
    let comp = comps.get(lc(c.component));
    if (!comp) comps.set(lc(c.component), comp = { component: c.component, stages: new Map() });
    for (const s of c.stages) {
      let pool = comp.stages.get(lc(s.stage));
      if (!pool) comp.stages.set(lc(s.stage), pool = { stage: { stage: s.stage, plan: 0, done: 0, left: 0, nextUnit: null, parts: [], madeDay: 0, madeNight: 0 }, parts: new Map() });
      pool.stage.plan += s.plan; pool.stage.done += s.done; pool.stage.left += s.left; pool.stage.madeDay += s.madeDay; pool.stage.madeNight += s.madeNight;
      const units = Math.min(s.done, s.plan);
      for (const p of s.parts) {
        const k = `${p.no !== null ? `#${p.no}` : lc(p.name)}|${p.perUnit}`;
        const got = pool.parts.get(k);
        if (got) { got.part.needed += p.needed; got.part.done += p.done; got.part.left += Math.max(p.left, 0); got.part.loose += p.loose; got.units += units; got.plan += s.plan; }
        else pool.parts.set(k, { part: { ...p, left: Math.max(p.left, 0), next: null, missing: false }, units, plan: s.plan });
      }
    }
  }
  const components: OrderPartsComponent[] = [...comps.values()].map((comp) => ({
    component: comp.component,
    stages: [...comp.stages.values()].sort((x, y) => stageRank(x.stage.stage) - stageRank(y.stage.stage)).map(({ stage, parts }) => {
      const list = [...parts.values()];
      const marks = nextUnitMarks(list.map(({ part, units, plan }) => ({ key: part.key, perUnit: part.perUnit, done: part.done, units, plan })));
      return { ...stage, parts: list.map(({ part }, i) => ({ ...part, ...marks[i] })) };
    }),
  }));
  // what the unit does not count, summed by component (information only, #871)
  const outside = new Map<string, OrderPartsOutside>();
  for (const b of blocks) for (const x of b.outside) {
    const got = outside.get(lc(x.component));
    if (got) { got.plan += x.plan; got.done += x.done; } else outside.set(lc(x.component), { ...x });
  }
  const first = blocks[0];
  return {
    key: `bom|${lc(bom)}`, line: first.line, mo: "", soi: "", fgBom: bom, bom: first.bom, month: [...new Set(blocks.map((b) => b.month).filter(Boolean))].join(", "),
    plannedQty: blocks.reduce((n, b) => n + b.plannedQty, 0), status: "", components, outside: [...outside.values()],
  };
}
