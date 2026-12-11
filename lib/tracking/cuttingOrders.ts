// Free nesting from orders (#392, ADR 0039 addendum): the transformer plan orders still to cut, as the planner reads them
// (GET /api/planning/order-parts). Pure, server side. Every figure is the engine's (`orderPartsOf`, the Parts window's
// blocks, #390) at the Cutting stage: "cut" = pieces recorded at Cutting per part # on the cutting papers, loose pieces
// included (Beda 11-12); "left" = needed - cut. A part # carries its drawings in the cutting library through its Parts Map
// line (`libNames`, #391); the planner turns drawings and pieces into nesting lines. Nothing here is a second count.
import type { Cell, Grid } from "./engine";
import type { OrderParts } from "./engine/types";
import { moKey } from "./engine/inputs/text";
import { mapLineFields, norm } from "./partsMap";
import { PMAP_COLS } from "./engine/inputs/tables";

/** One part # of a component at Cutting: pieces per unit, needed, cut, left, and its library drawings. */
export interface CuttingPart { no: number | null; name: string; perUnit: number; needed: number; cut: number; left: number; libNames: string[] }
/** A component at Cutting: whole units planned, cut and left; its part # lines when the order's papers or parts map
 *  give them (none: the component is cut by whole units, its parts map unknown). */
export interface CuttingComponent { component: string; plan: number; cut: number; left: number; parts: CuttingPart[] }
/** A TR plan order (one plan row of an MO) with something left to cut. */
export interface CuttingOrder { so: string; mo: string; bom: string; month: string; qty: number; status: string; components: CuttingComponent[] }

const STAGE = "Cutting";
/** A plan component as the parts map names it (the engine reads "Core Frame" as "Core"). */
const comp = (c: Cell | undefined) => { const n = norm(c); return n === "core frame" ? "core" : n; };

/** The parts map's drawings by BoM + component + part # (live rows only: a voided row's cells are blank). */
function drawingsOf(pmap: Grid): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const r of pmap) {
    const f = mapLineFields(r);
    if (f.partNo !== null && f.libNames.length) out.set(`${norm(r[PMAP_COLS.model])}|${comp(f.component)}|${f.partNo}`, f.libNames);
  }
  return out;
}

/**
 * The TR plan orders with pieces left to cut, in the plan's order. `mos` = the picked MOs (matched as the engine matches
 * them: case and spaces left out): only those, with their part # lines and drawings; none = every order, without the part
 * lines (the list to pick from).
 */
export function cuttingOrders(blocks: readonly OrderParts[], pmap: Grid, mos?: readonly string[]): CuttingOrder[] {
  const want = mos && new Set(mos.map(moKey).filter(Boolean));
  const drawings = want ? drawingsOf(pmap) : null;
  const out: CuttingOrder[] = [];
  for (const b of blocks) {
    if (b.line !== "TX" || (want && !want.has(moKey(b.mo)))) continue;
    const components: CuttingComponent[] = [];
    for (const c of b.components) {
      const st = c.stages.find((s) => s.stage === STAGE);
      if (!st || st.left <= 0) continue;
      const parts = drawings ? st.parts.map((p): CuttingPart => ({
        no: p.no, name: p.name, perUnit: p.perUnit, needed: p.needed, cut: p.done, left: Math.max(p.left, 0),
        libNames: p.no === null ? [] : drawings.get(`${norm(b.bom)}|${comp(c.component)}|${p.no}`) ?? [],
      })) : [];
      components.push({ component: c.component, plan: st.plan, cut: st.done, left: st.left, parts });
    }
    if (components.length) out.push({ so: b.soi, mo: b.mo, bom: b.bom, month: b.month, qty: b.plannedQty, status: b.status, components });
  }
  return out;
}
