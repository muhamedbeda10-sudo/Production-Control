import "server-only";
import { componentName } from "@/lib/domain/componentName";
import { isBoxLine, type ProductLine } from "@/lib/domain/lines";
import type { OrderFiguresIn } from "@/lib/domain/orderFigures";
import type { BoardRow } from "@/lib/domain/orderBoard";
import type { LateWord } from "@/lib/domain/stationList";
import { deptLabel } from "@/lib/domain/terms";
import type { LedgerKind } from "@/lib/domain/traceLedger";
import { delaysOfMo, type DelayRow } from "@/lib/tracking/delays";
import { endKey, lastEnd, type OrderEnd } from "@/lib/domain/orderEnd";
import { expectedOf, type Expected } from "@/lib/tracking/orderSays";
import type { LvTrackerRow } from "@/lib/tracking/trackerRows";
import { componentFinishView, orderEndsView } from "./componentFlow";
import { soonEnough } from "./soonEnough";
import { delaysView } from "./delays";
import { withLine } from "./line";
import { getLvTrace } from "./lvTrace";
import { lateList, wordsOf } from "./ordersByStation";
import { paperDay } from "./tracking";
import { oneOrder, type OneOrder } from "./oneOrder";
import { logError } from "./errorLog";
import { bomHasPartsMap } from "./partsMap";
import { getTrace, type TraceCloseoutRow, type TraceResult } from "./trace";

// One order's new page (ADR 0134), one shape for the three lines: the order as Orders reads it and what finishes it
// (oneOrder.ts), late by the one late list, each component's expected finish as the Production flow report has it, and
// its records as today's page reads them (trace.ts, lvTrace.ts). Composes only.

/** A line of its papers: a paper counted on it, a line no paper made, or its extra work. */
export interface OrderPaper {
  id: string; kind: LedgerKind; day: string; shift: string; mo: string; stage: string; machine: string; item: string;
  partsNo: string; pieces: number | null; qty: number; source: string;
}
export interface OrderFinish { /** The order's one expected finish (R035), of a BoM the last of its orders'. */ whole: OrderEnd | null; expected: Record<string, Expected>; paceDays: number | null }
export interface OrderPage {
  scope: "mo" | "bom"; name: string; bom: string;
  one: OneOrder | null; figures: OrderFiguresIn;
  /** The late orders of the line by number, for the order and the list beside it. */
  late: Record<string, LateWord>;
  /** Each component's expected finish; still being read when null (`later` brings it). */
  finish: OrderFinish | null;
  papers: OrderPaper[]; planRows: TraceResult["orders"]; closing: TraceCloseoutRow[];
  /** Every delay note of the order up to the day on screen, the newest first. */
  notes: DelayRow[];
  /** Other BoMs of the family. */
  siblings: string[]; noPartsMap: boolean;
}

export async function orderPage(line: ProductLine, of: { mo?: string; bom?: string }, day: string, see: { closeout: boolean }): Promise<{ page: OrderPage; later: Promise<OrderFinish> | null } | null> {
  const flow = paperDay(day).then((x) => Promise.all([componentFinishView(x), orderEndsView(day)])).catch((e) => { console.error("[order] expected finish", e); return null; });
  const [records, one, late, delays] = await Promise.all([
    recordsOf(line, of, day, see.closeout), oneOrder(line, of, day), lateList(day), of.mo ? delaysView() : null,
  ]);
  if (!records) return null;
  const mos = one?.rows.map((r: BoardRow) => r.mo) ?? [];
  const finishing = flow.then((got): OrderFinish => { const [f, ends] = got ?? []; return { whole: lastEnd(mos.flatMap((m) => ends?.get(endKey(line, m)) ?? [])), expected: one && f ? expectedOf(one.needs, mos, f.rows.filter((r) => r.line === line)) : {}, paceDays: f?.paceDays ?? null }; }).catch((e: unknown): OrderFinish => { logError("the expected finish of an order failed", e); return { whole: null, expected: {}, paceDays: null }; });
  const finish = await soonEnough(finishing);
  const page: OrderPage = {
    ...records, one, finish, scope: of.mo ? "mo" : "bom",
    late: Object.fromEntries(wordsOf((late ?? []).filter((o) => o.line === line))),
    notes: delays && of.mo ? delaysOfMo(delays.rows, of.mo).filter((n) => n.noteId !== null && (!n.noted || n.noted <= day)).reverse() : [],
  };
  return { page, later: finish ? null : finishing };
}

type Records = Pick<OrderPage, "name" | "bom" | "figures" | "papers" | "planRows" | "closing" | "siblings" | "noPartsMap">;

/** A panel's or a box's row on its line's plan, in the shape of the transformers' weekly rows. */
const planRowOf = (r: LvTrackerRow, i: number): OrderPage["planRows"][number] => ({
  id: i, planNo: 0, planLabel: [r.months.join(", "), r.planWeek && `week ${r.planWeek}`].filter(Boolean).join(", ") || "No month", mo: r.mo,
  item: r.product ?? r.secItem ?? "", description: [r.fgCode, r.customer, r.soi].filter(Boolean).join(", ") || null,
  requiredQty: r.state.required, plannerBalance: null, targetQty: 0, remark: [r.remarks, r.materialsRemarks].filter(Boolean).join(". "),
});

async function recordsOf(line: ProductLine, of: { mo?: string; bom?: string }, day: string, closeout: boolean): Promise<Records | null> {
  if (isBoxLine(line)) {
    const t = await withLine(line, () => getLvTrace(of, line, day)), { whole } = t.progress;
    return !t.exists ? null : {
      name: t.key, bom: t.bom, planRows: t.members.map(planRowOf), closing: [], siblings: [], noPartsMap: false,
      figures: { ordered: whole.required, finished: whole.paint, delivered: whole.delivered || null, left: Math.max(0, whole.required - whole.paint) },
      papers: t.timeline.map((e, i) => ({ id: `${i}`, kind: e.kind, day: e.dateISO, shift: e.shift, mo: e.mo ?? "", stage: e.stage, machine: e.machine, item: e.part ? componentName(e.part) : "", partsNo: e.partsNo, pieces: e.pieces, qty: e.qty, source: e.source })),
    };
  }
  const t = await withLine("TR", () => getTrace(of, { closeout, day }));
  if (!t.exists) return null;
  return {
    name: t.key, bom: t.bom, planRows: t.orders, closing: t.closeout, siblings: t.siblings,
    noPartsMap: !!t.bom && (await bomHasPartsMap(t.bom)) === false,
    figures: { ordered: t.requiredSets, finished: t.completeSets, delivered: t.deliveredSets, left: Math.max(0, t.requiredSets - t.completeSets) },
    papers: t.ledger.map((l) => ({ id: String(l.id), kind: l.kind, day: l.dateISO, shift: l.shift, mo: l.mo, stage: deptLabel(l.dept), machine: l.machine, item: l.item, partsNo: l.partsNo, pieces: l.pieces, qty: l.qty, source: l.source })),
  };
}
