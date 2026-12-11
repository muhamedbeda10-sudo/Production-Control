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
/** A TR plan order (one plan row of an MO, `key` the row's) with something left to cut. */
export interface CuttingOrder { key: string; so: string; mo: string; bom: string; month: string; qty: number; status: string; components: CuttingComponent[] }

const STAGE = "Cutting";
/** A plan component as the parts map names it (the engine reads "Core Frame" as "Core"). */
const comp = (c: Cell | undefined) => { const n = norm(c); return n === "core frame" ? "core" : n; };

/** A parts map line's name and its drawings in the cutting library. */
type Drawings = { name: string; libNames: string[] };
/** The parts map's lines with drawings by BoM + component + part # (live rows only: a voided row's cells are blank). */
function drawingsOf(pmap: Grid): Map<string, Drawings> {
  const out = new Map<string, Drawings>();
  for (const r of pmap) {
    const f = mapLineFields(r);
    if (f.partNo !== null && f.libNames.length) out.set(`${norm(r[PMAP_COLS.model])}|${comp(f.component)}|${f.partNo}`, { name: f.name, libNames: f.libNames });
  }
  return out;
}

/** A part line's drawings: its plan BoM map line's, when that line is the same part (the papers of an MO may name its
 *  parts under another map, whose part # is another part: then none, so nothing wrong is nested). */
function drawingsFor(drawings: ReadonlyMap<string, Drawings>, bom: string, component: string, no: number | null, name: string): string[] {
  const line = no === null ? undefined : drawings.get(`${norm(bom)}|${comp(component)}|${no}`);
  return line && (!norm(name) || !norm(line.name) || norm(name) === norm(line.name)) ? line.libNames : [];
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
    if (b.line !== "TX" || !moKey(b.mo) || (want && !want.has(moKey(b.mo)))) continue; // a plan row with no MO cannot be picked
    const components: CuttingComponent[] = [];
    for (const c of b.components) {
      const st = c.stages.find((s) => s.stage === STAGE);
      if (!st || st.left <= 0) continue;
      const parts = drawings ? st.parts.map((p): CuttingPart => ({
        no: p.no, name: p.name, perUnit: p.perUnit, needed: p.needed, cut: p.done, left: Math.max(p.left, 0),
        libNames: drawingsFor(drawings, b.bom, c.component, p.no, p.name),
      })) : [];
      components.push({ component: c.component, plan: st.plan, cut: st.done, left: st.left, parts });
    }
    if (components.length) out.push({ key: b.key, so: b.soi, mo: b.mo, bom: b.bom, month: b.month, qty: b.plannedQty, status: b.status, components });
  }
  return out;
}
