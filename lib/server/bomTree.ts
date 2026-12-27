import "server-only";
import type { ProductLine } from "@/lib/domain/lines";
import { bomTreeOf, type BomTree } from "@/lib/tracking/bomTree";
import { norm } from "@/lib/tracking/partsMap";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { bomPartsCheck } from "./bomPartsCheck";
import { oneOrder } from "./oneOrder";
import { partsMapView } from "./partsMap";
import { oncePerInputs } from "./perInputs";
import { bomsOnPlan, planBomOf } from "./planBoms";
import { engineTracker, logRowsOf } from "./tracking";

// A BoM's tree (#1398): the order page's own components and parts, the map its papers count by, the map's own check and
// the rows recorded on it, put together by lib/tracking/bomTree.ts. Read by the order's page, its side panel, Setup's
// parts maps and the assistant.

export async function bomTree(line: ProductLine, of: { mo?: string; bom?: string }, day: string): Promise<BomTree | null> {
  const [one, asked] = await Promise.all([oneOrder(line, of, day), of.bom ? partsMapView(line, of.bom, { fg: "" }) : null]);
  const bom = one?.rows[0]?.bom || of.bom || "";
  if (!one && !asked?.model) return null;
  const run = await engineTracker(day), bomOf = run ? planBomOf(run, day) : (e: LogEntry) => e.bom || e.fg;
  const mos = new Set((one?.rows ?? []).map((r) => norm(r.mo)));
  const [view, check, rows] = await Promise.all([
    of.mo ? partsMapView(line, bom, { mo: of.mo }) : asked,
    bomPartsCheck(line).catch(() => null),
    logRowsOf(day, (e) => e.line === line && (of.mo ? mos.has(norm(e.mo)) || mos.has(norm(e.placedMo)) || !!e.placedOn?.some((p) => mos.has(norm(p.mo))) : norm(e.bom || e.fg) === norm(bom) || norm(bomOf(e)) === norm(bom))),
  ]);
  const refused = Object.fromEntries((check?.issues ?? []).flatMap((i) => { const id = i.card?.input.line_id; return i.kind === "lineInvalid" && typeof id === "number" ? [[id, i.what]] : []; }));
  return bomTreeOf({
    line, bom, day, scope: of.mo ? "mo" : "bom", name: of.mo ? one?.rows[0]?.mo ?? of.mo : bom, map: view?.model ?? null,
    orders: (one?.rows ?? []).map((r) => ({ mo: r.mo, ordered: r.required, finished: r.made, due: r.due })), needs: one?.needs ?? [],
    lines: (view?.rows ?? []).filter((r) => !r.voided).map((r) => ({ id: r.id, component: r.component, partNo: r.partNo, name: r.name, pcs: r.pcs, key: r.key, group: r.group })), rows, refused,
  });
}

/** The trees of every BoM the plans hold as of a day, for a question that names none (the assistant's set, a report). */
export const bomTrees = oncePerInputs(async (day: string): Promise<BomTree[]> => {
  const run = await engineTracker(day), out: BomTree[] = [];
  // one after another: a hundred side by side would hold the server from the pages
  for (const b of run ? bomsOnPlan(run, day) : []) { const t = await bomTree(b.line, { bom: b.bom }, day); if (t) out.push(t); }
  return out;
}, 2);
