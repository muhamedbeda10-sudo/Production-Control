// The Parts window (#390, #404): an MO's components, stages and parts to date, as the engine's Details tab lists them
// (`orderPartsOf`, beside the run's result), and a BoM's over all its MOs. Pure, server side (it reads the engine's MO
// key): picks an MO's blocks of one product line and sums a BoM's; the figures are the engine's, the next-unit marks of a
// BoM the shared rule's (lib/domain/rules/nextUnit.ts). The window's own sums: `orderPartsSummary.ts` (the browser loads it).
import type { OrderPart, OrderParts, OrderPartsComponent, OrderPartsStage } from "./engine/types";
import { moKey } from "./engine/inputs/text";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { holdsNextUnitBack, shortForNextUnit } from "@/lib/domain/rules/nextUnit";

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

type Pool = { stage: OrderPartsStage; units: number; plan: number; parts: Map<string, OrderPart> };
const lc = (s: string) => s.trim().toLowerCase();

/** A BoM over all its MOs' blocks (#404): each component x stage summed (plan, whole units, left), each part summed
 *  (needed, done, left), and the next unit of the BoM's pieces pooled: the parts that hold it back and the pieces short,
 *  by the engine's own rule over the MOs that list parts at that stage. A component one MO has done at every stage
 *  (stage '') counts as done at each stage the others list. Null when there are no blocks. */
export function partsOfBom(bom: string, blocks: readonly OrderParts[]): OrderParts | null {
  if (!blocks.length) return null;
  const comps = new Map<string, { component: string; stages: Map<string, Pool>; allDone: number }>();
  for (const b of blocks) for (const c of b.components) {
    let comp = comps.get(lc(c.component));
    if (!comp) comps.set(lc(c.component), comp = { component: c.component, stages: new Map(), allDone: 0 });
    for (const s of c.stages) {
      if (!s.stage) { comp.allDone += s.plan; continue; }
      let pool = comp.stages.get(lc(s.stage));
      if (!pool) comp.stages.set(lc(s.stage), pool = { stage: { stage: s.stage, plan: 0, done: 0, left: 0, parts: [] }, units: 0, plan: 0, parts: new Map() });
      pool.stage.plan += s.plan; pool.stage.done += s.done; pool.stage.left += s.left;
      if (!s.parts.length) continue;
      pool.units += s.done; pool.plan += s.plan;
      for (const p of s.parts) {
        const k = p.no !== null ? `#${p.no}` : lc(p.name);
        const got = pool.parts.get(k);
        if (got) { got.needed += p.needed; got.done += p.done; got.left += p.left; }
        else pool.parts.set(k, { ...p, next: 0, missing: false });
      }
    }
  }
  const components: OrderPartsComponent[] = [...comps.values()].map((comp) => {
    if (!comp.stages.size) return { component: comp.component, stages: [{ stage: "", plan: comp.allDone, done: comp.allDone, left: 0, parts: [] }] };
    const stages = [...comp.stages.values()].map(({ stage, units, plan, parts }) => {
      const list = [...parts.values()];
      const back = holdsNextUnitBack(units, plan, list);
      list.forEach((p, i) => { p.missing = back[i]; p.next = shortForNextUnit(units, plan, p); });
      return { ...stage, plan: stage.plan + comp.allDone, done: stage.done + comp.allDone, parts: list };
    });
    return { component: comp.component, stages };
  });
  const first = blocks[0];
  return {
    key: `bom|${lc(bom)}`, line: first.line, mo: "", soi: "", fgBom: bom, bom: first.bom, month: [...new Set(blocks.map((b) => b.month).filter(Boolean))].join(", "),
    plannedQty: blocks.reduce((n, b) => n + b.plannedQty, 0), status: "", components,
  };
}
