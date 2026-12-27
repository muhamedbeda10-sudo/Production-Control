import "server-only";
import { screenLineOf } from "@/lib/domain/lines";
import { sameComponent } from "@/lib/domain/orderList";
import { fitsOf, type Fit, type FitBom, type LooseAsk } from "@/lib/tracking/looseFits";
import { mapLineFields, norm } from "@/lib/tracking/partsMap";
import { oncePerInputs } from "./perInputs";
import { engineTracker } from "./tracking";

// Which BoM a loose component could go to (#1398): the parts maps and the units the orders still need, as the run of the
// day has them; the choosing is lib/tracking/looseFits.ts.

const fitBoms = oncePerInputs(async (day: string): Promise<FitBom[]> => {
  const run = await engineTracker(day);
  if (!run) return [];
  const by = new Map<string, FitBom>();
  const at = (line: FitBom["line"], bom: string) => { const k = `${line}|${norm(bom)}`; let b = by.get(k); if (!b) by.set(k, (b = { line, bom, components: [] })); return b; };
  const part = (b: FitBom, component: string) => { let c = b.components.find((x) => sameComponent(x.component, component)); if (!c) b.components.push((c = { component, parts: [], open: [] })); return c; };
  for (const cells of run.pmap) {
    const line = screenLineOf(cells[0]), bom = String(cells[1] ?? "").trim(), f = mapLineFields(cells);
    if (line && bom && f.component && !f.group.length) part(at(line, bom), f.component).parts.push({ no: f.partNo, name: f.name, pcs: f.pcs });
  }
  for (const o of run.parts) {
    const line = screenLineOf(o.line), bom = (o.bom || o.fgBom).trim();
    if (!line || !bom || !o.mo) continue;
    for (const c of o.components) for (const s of c.stages) if (s.left > 0) part(at(line, bom), c.component).open.push({ stage: s.stage, left: s.left, mo: o.mo });
  }
  return [...by.values()];
}, 2);

/** The places for each of these, on the day of the page. */
export async function looseFits(day: string, asks: readonly LooseAsk[]): Promise<Fit[][]> {
  if (!asks.length) return [];
  const boms = await fitBoms(day);
  return asks.map((a) => fitsOf(a, boms));
}
