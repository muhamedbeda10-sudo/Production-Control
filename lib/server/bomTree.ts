import "server-only";
import type { ProductLine } from "@/lib/domain/lines";
import { bomTreeOf, type BomTree } from "@/lib/tracking/bomTree";
import { byBom } from "@/lib/tracking/dayTree";
import { norm } from "@/lib/tracking/partsMap";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { partedBy } from "@/lib/tracking/rowPlaces";
import { bomPartsCheck } from "./bomPartsCheck";
import { oneOrder } from "./oneOrder";
import { partsMapView } from "./partsMap";
import { oncePerInputs } from "./perInputs";
import { bomsOnPlan, planBomOf, type PlanBom } from "./planBoms";
import { engineTracker, logRowsOf } from "./tracking";

// A BoM's tree (#1398): the order page's own components and parts, the map its papers count by, the map's own check and
// the rows recorded on it, put together by lib/tracking/bomTree.ts. Read by the order's page, its side panel, Setup's
// parts maps and the assistant.

export async function bomTree(line: ProductLine, of: { mo?: string; bom?: string }, day: string): Promise<BomTree | null> {
  const [one, asked, run] = await Promise.all([oneOrder(line, of, day), of.bom ? partsMapView(line, of.bom, { fg: "" }) : null, engineTracker(day)]);
  // a name that is no BoM of the plan is a map's own (a panel's or a box's): the BoMs made by it say where it stands
  const madeBy = !one && of.bom && run ? await bomsOfMap(line, asked?.model ?? of.bom, bomsOnPlan(run, day)) : [];
  if (madeBy.length === 1) return bomTree(line, { bom: madeBy[0] }, day);
  if (!one && !asked?.model) return null;
  const bom = one?.rows[0]?.bom || of.bom || "", bomOf = run && planBomOf(run, day), mos = new Set((one?.rows ?? []).map((r) => norm(r.mo)));
  // its rows are those the plan reads as its own; a map's name the plan does not have, those that write it
  const onBom = (e: LogEntry) => { const at = bomOf?.(e); return (at?.line === line && norm(at.bom) === norm(bom)) || (!one && e.line === line && norm(e.bom || e.fg) === norm(bom)); };
  const ofBom = (e: LogEntry) => (bomOf ? byBom(e, bomOf) : [e]).filter(onBom);
  // where a row was placed decides, not the order its paper names
  const onMo = (e: LogEntry) => (e.placedOn?.length ? e.placedOn.some((p) => mos.has(norm(p.mo))) : mos.has(norm(e.mo)));
  const [view, check, rows] = await Promise.all([of.mo ? partsMapView(line, bom, { mo: of.mo }) : asked, bomPartsCheck(line).catch(() => null), logRowsOf(day, (e) => ofBom(e).length > 0 || (!!of.mo && onMo(e)))]);
  const refused = Object.fromEntries((check?.issues ?? []).flatMap((i) => { const id = i.card?.input.line_id; return i.kind === "lineInvalid" && typeof id === "number" ? [[id, i.what]] : []; }));
  return bomTreeOf({
    line, bom, day, scope: of.mo ? "mo" : "bom", name: of.mo ? one?.rows[0]?.mo ?? of.mo : bom, map: view?.model ?? null, madeBy,
    orders: (one?.rows ?? []).map((r) => ({ mo: r.mo, ordered: r.required, finished: r.made, due: r.due })), needs: one?.needs ?? [],
    lines: (view?.rows ?? []).filter((r) => !r.voided).map((r) => ({ id: r.id, component: r.component, partNo: r.partNo, name: r.name, pcs: r.pcs, key: r.key, group: r.group })), refused,
    ...(of.mo ? { rows: rows.filter(onMo), mapRows: rows.flatMap(ofBom), took: (e: LogEntry) => tookOf(e, mos) } : { rows: rows.flatMap(ofBom) }),
  });
}

/** The pieces an order took of a row, by the units on each order it was placed on and what went on none. */
function tookOf(e: LogEntry, mos: ReadonlySet<string>): number {
  const on = e.placedOn ?? [], units = on.map((p) => p.units ?? 0), all = units.reduce((n, u) => n + u, 0), w = e.went;
  const over = w && w.orders > 0 ? (all * w.outside) / w.orders : 0;
  return partedBy(e.qty ?? 0, [...units, over]).reduce((n, x, i) => n + (i < on.length && mos.has(norm(on[i].mo)) ? x : 0), on.length ? 0 : e.qty ?? 0);
}

/** The BoMs of the plan whose papers count by a map. */
async function bomsOfMap(line: ProductLine, map: string, boms: readonly PlanBom[]): Promise<string[]> {
  const out: string[] = [];
  for (const b of boms) if (b.line === line && norm((await partsMapView(line, b.bom, { fg: "" }))?.model ?? "") === norm(map)) out.push(b.bom);
  return out;
}

/** The trees of every BoM the plans hold as of a day, for a question that names none (the assistant's set, a report). */
export const bomTrees = oncePerInputs(async (day: string): Promise<BomTree[]> => {
  const run = await engineTracker(day), out: BomTree[] = [];
  // one after another: a hundred side by side would hold the server from the pages
  for (const b of run ? bomsOnPlan(run, day) : []) { const t = await bomTree(b.line, { bom: b.bom }, day); if (t) out.push(t); }
  return out;
}, 2);
