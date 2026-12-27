import "server-only";
import type { ProductLine } from "@/lib/domain/lines";
import { bomTreeOf, type BomTree } from "@/lib/tracking/bomTree";
import { norm } from "@/lib/tracking/partsMap";
import type { LogEntry } from "@/lib/tracking/recordingLog";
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
  const onBom = (e: LogEntry) => { const at = bomOf?.(e); return (at?.line === line && norm(at.bom) === norm(bom)) || (e.line === line && norm(e.bom || e.fg) === norm(bom)); };
  const onMo = (e: LogEntry) => mos.has(norm(e.mo)) || mos.has(norm(e.placedMo)) || !!e.placedOn?.some((p) => mos.has(norm(p.mo)));
  const [view, check, rows] = await Promise.all([of.mo ? partsMapView(line, bom, { mo: of.mo }) : asked, bomPartsCheck(line).catch(() => null), logRowsOf(day, (e) => onBom(e) || (!!of.mo && onMo(e)))]);
  const refused = Object.fromEntries((check?.issues ?? []).flatMap((i) => { const id = i.card?.input.line_id; return i.kind === "lineInvalid" && typeof id === "number" ? [[id, i.what]] : []; }));
  return bomTreeOf({
    line, bom, day, scope: of.mo ? "mo" : "bom", name: of.mo ? one?.rows[0]?.mo ?? of.mo : bom, map: view?.model ?? null, madeBy,
    orders: (one?.rows ?? []).map((r) => ({ mo: r.mo, ordered: r.required, finished: r.made, due: r.due })), needs: one?.needs ?? [],
    lines: (view?.rows ?? []).filter((r) => !r.voided).map((r) => ({ id: r.id, component: r.component, partNo: r.partNo, name: r.name, pcs: r.pcs, key: r.key, group: r.group })), refused,
    ...(of.mo ? { rows: rows.filter(onMo), mapRows: rows.filter(onBom), share: (e: LogEntry) => shareOf(e, mos) } : { rows }),
  });
}

/** What an order took of a row placed on several, by the units on each. */
function shareOf(e: LogEntry, mos: ReadonlySet<string>): number {
  const on = e.placedOn ?? [], all = on.reduce((n, p) => n + (p.units ?? 0), 0);
  return on.length > 1 && all > 0 ? on.filter((p) => mos.has(norm(p.mo))).reduce((n, p) => n + (p.units ?? 0), 0) / all : 1;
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
