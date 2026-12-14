import "server-only";
import { prisma } from "@/lib/db";
import type { MasterTrackerRow } from "@/lib/tracking/trackerRows";
import { engineTraceLines, engineTracker } from "./tracking";
import { weeklyPlans } from "./weeklyPlans";
import type { TraceEntry } from "@/lib/tracking/placedLog";
import { ITEMS, isPaintExempt, type Item } from "@/lib/domain/constants";
import { groupKey } from "@/lib/domain/bom";
import { toISODate, isoOf, MONTH_NAMES } from "@/lib/domain/dates";
import { isDoneStatus } from "@/lib/domain/closeout";
import { setsThrough, type TraceStage } from "@/lib/domain/traceSets";
import { isShotBlastStage } from "@/lib/domain/terms";
import { normMo } from "@/lib/domain/mo";

// One project's whole life — the Trace page. Works on a single manufacturing
// order (mo) OR a whole code (bom), over EVERY stage (Cut → Welding → Painting /
// Shot Blast → Delivered). Read from the engine's plans and papers, the weekly
// plan's orders and the Close-out log only: the old app's tables from before
// 09-12 (Daily log, order registry, notes, returns) are not read since #417.

export interface TracePipelineRow {
  item: Item;
  active: boolean; // the project needs this component (rule-eligible & not N/A)
  required: number; // Σ planQty − OSP over the scope's orders (0 when N/A)
  osp: number;
  cut: number;
  weld: number;
  blasted: number; // Shot Blast — every component passes it after welding
  finished: number; // Painting, or Shot Blast for the paint-exempt core (CF)
  delivered: number;
  finishLabel: "SHB" | "Paint";
}

export interface TraceResult {
  scope: "mo" | "bom";
  key: string; // the mo or bom queried
  bom: string; // resolved BOM (same as key in bom mode)
  exists: boolean; // appears anywhere (plans / weekly plan orders / papers)
  // identity
  members: {
    mo: string;
    soi: string | null;
    kva: string | null;
    rating: string | null;
    urgent: boolean;
    priority: boolean;
    status: string;
    planQty: number;
    complete: number; // finished sets (from the master tracker)
    months: string[];
  }[];
  kva: string | null;
  rating: string | null;
  anyUrgent: boolean;
  siblings: string[]; // same family (base + M number), bom mode only
  // where is it now
  pipeline: TracePipelineRow[];
  requiredSets: number; // Σ order qty (base-item sets)
  completeSets: number; // Σ finished sets (min across the base components)
  deliveredSets: number; // Σ delivered sets
  /** Sets through each stage: per order the least among the components it
   *  needs (lib/domain/traceSets.ts). Painting is the finishing stage — the
   *  core's shot blast, the others' paint — and equals completeSets. */
  stageSets: Record<TraceStage, number>;
  // raw (secondary, collapsed in the UI): the weekly plans' orders, and the papers as the engine placed them
  orders: {
    id: number; planNo: number; planLabel: string; mo: string; description: string | null;
    item: string; requiredQty: number; plannerBalance: number | null; targetQty: number; remark: string;
  }[];
  ledger: {
    id: number; dateISO: string; dept: string; item: string; qty: number; source: string;
    /** A paper's Parts # and the pieces it wrote ("" / null on a line no paper made, #453). */
    partsNo: string; pieces: number | null;
    /** The machine the paper names ("" when none, #475). */
    machine: string;
    /** The order the paper's row was placed on. */
    mo: string;
  }[];
  orderPlans: string[]; // labels of the plans this code was planned in
  /** The Close-out log's rows born from this order's closings (painting / shot
   *  blast) — the ERP's MO the clerk typed, the qty, and whether it is closed. */
  closeout: TraceCloseoutRow[];
}

export interface TraceCloseoutRow {
  id: number;
  dateISO: string;
  item: string;
  product: string;
  closeoutMo: string; // "" = not typed yet
  qty: number;
  status: string;
  done: boolean;
  /** The moment it was closed, as an ISO instant (unlike `dateISO`, which is a
   *  day) — formatted on the factory clock, so it reads as the Close-out log does. */
  doneAtISO: string | null;
  fgCode: string;
  /** Who last changed the row. */
  by: string | null;
}

/** The core's SHB on the Plan Tracker is never less than its plan Paint (its last plan stage, lib/tracking/oldTracker.ts):
 *  that rest is a line of its own, so the core's shot-blast lines add up to the Plan Tracker's too. */
function coreFinish(rows: readonly MasterTrackerRow[], lines: TraceEntry[]): TraceEntry[] {
  const extra = rows.flatMap((r): TraceEntry[] => {
    const mo = r.mo.toUpperCase();
    const placed = lines.filter((l) => l.mo.toUpperCase() === mo && l.part === "Core" && isShotBlastStage(l.stage)).reduce((t, l) => t + l.qty, 0);
    const rest = r.items.CF.eligible ? r.items.CF.shp - placed : 0;
    return rest > 0 ? [{ day: null, shift: "", stage: "Shot Blasting", part: "Core", mo: r.mo, qty: rest, partsNo: "", pieces: null, machine: "", kind: "carried", source: "Counted from the core's plan Paint (its last plan stage)", i: null }] : [];
  });
  return [...lines, ...extra];
}


/** `closeout`: read the order's rows on the Close-out log — false for whoever does not
 *  see the Close-out log, whose trace then carries none (and no On Close-out tab). */
export async function getTrace(scopeIn: { mo?: string; bom?: string }, opts: { closeout?: boolean } = {}): Promise<TraceResult> {
  const mo = (scopeIn.mo ?? "").trim();
  const bom = (scopeIn.bom ?? "").trim();
  const isMo = !!mo;

  const [plans, masterRows] = await Promise.all([
    weeklyPlans(),
    // the Plan Tracker's own rows: the sheet's plans counted by the engine (09-12)
    // a failed run is an error on the page, never an empty trace shown as zeros (D230)
    engineTracker().then((t) => t?.tr ?? []),
  ]);

  // the weekly plans' orders in scope (ADR 0084: given back from the engine's weekly rows), by plan, MO and item
  const inScope = (o: { mo: string; bom: string }) => (isMo ? o.mo === mo : o.bom === bom);
  const orders = plans.flatMap((p) => p.orders.filter(inScope).map((o) => ({ ...o, planNo: p.planNo })))
    .sort((a, b) => a.planNo - b.planNo || a.mo.localeCompare(b.mo) || a.item.localeCompare(b.item))
    .map((o, id) => ({ ...o, id }));

  // ---- plan labels ("July 2026", disambiguated) ----
  const planMonth = new Map(plans.map((p) => [p.planNo, `${MONTH_NAMES[p.startDate.getUTCMonth()]} ${p.startDate.getUTCFullYear()}`]));
  const monthCount = new Map<string, number>();
  for (const m of planMonth.values()) monthCount.set(m, (monthCount.get(m) ?? 0) + 1);
  const planLabel = (n: number) => {
    const m = planMonth.get(n);
    if (!m) return `Plan ${n}`;
    return (monthCount.get(m) ?? 0) > 1 ? `${m} · P${n}` : m;
  };

  const rows = masterRows.filter((r) => (isMo ? normMo(r.mo) === normMo(mo) : r.bom.toUpperCase() === bom.toUpperCase()));
  const resolvedBom = rows[0]?.bom ?? orders[0]?.bom ?? bom;
  // the orders' MOs, and the one asked for, as every reader compares an MO (normMo)
  const mosInScope = [...new Set([...rows.map((r) => normMo(r.mo)), ...(isMo ? [normMo(mo)] : [])])].filter(Boolean);
  // the papers as the engine placed them on these orders, and where the rest of each figure comes from (audit LOG-5):
  // Trace's ledger adds up to the Plan Tracker's figures, stage by stage; the Close-out log's rows kept under these
  // orders (by the order on the row, #417), read at the same time
  const [traceLines, closeoutRows] = await Promise.all([
    engineTraceLines(new Set(mosInScope), "TX").catch(() => []),
    mosInScope.length && opts.closeout !== false
      ? prisma.closeoutEntry.findMany({
          // the plans' spelling as kept on the row, and its normal form
          where: { orderMo: { in: [...new Set([...rows.map((r) => r.mo), ...mosInScope])] } },
          orderBy: [{ date: "asc" }, { id: "asc" }],
          select: { id: true, date: true, product: true, closeoutMo: true, qty: true, status: true, doneAt: true, fgCode: true, orderItem: true, recordedBy: true },
        })
      : [],
  ]);
  const paperRows = coreFinish(rows, traceLines);

  // ---- identity: the order(s) in scope ----
  const members = rows.map((r) => ({
    mo: r.mo, soi: r.soi, kva: r.kva, rating: r.rating, urgent: r.urgent, priority: r.priority, status: r.status,
    planQty: r.required, complete: r.complete, months: r.months,
  })).sort((a, b) => (a.mo < b.mo ? -1 : 1));

  // ---- pipeline: reuse the master-tracker computation (capped, OSP-credited) ----
  const pipeline: TracePipelineRow[] = ITEMS.map((it) => {
    const active = rows.some((r) => r.items[it].eligible && !r.items[it].excluded);
    let required = 0, osp = 0, cut = 0, weld = 0, paint = 0, shp = 0, delivered = 0;
    for (const r of rows) {
      const c = r.items[it];
      if (!c.eligible || c.excluded) continue;
      required += Math.max(0, r.required - c.osp);
      osp += c.osp;
      cut += c.cut; weld += c.weld; paint += c.paint; shp += c.shp; delivered += c.delivered;
    }
    return {
      item: it, active, required, osp, cut, weld,
      blasted: shp,
      finished: isPaintExempt(it) ? shp : paint,
      delivered,
      finishLabel: isPaintExempt(it) ? "SHB" : "Paint",
    };
  });

  const requiredSets = rows.reduce((s, r) => s + r.required, 0);
  const completeSets = rows.reduce((s, r) => s + r.complete, 0);
  // sets through a stage = per order, the least among the components it needs
  const setsAt = (of: (c: MasterTrackerRow["items"][Item]) => number) => rows.reduce((n, r) => {
    const need = ITEMS.filter((it) => r.items[it].eligible && !r.items[it].excluded);
    return n + setsThrough(r.required, need.map((it) => ({ done: of(r.items[it]), osp: r.items[it].osp })));
  }, 0);
  const deliveredSets = setsAt((c) => c.delivered);
  const stageSets = { Cut: setsAt((c) => c.cut), Welding: setsAt((c) => c.weld), ShotBlast: setsAt((c) => c.shp), Painting: completeSets, Delivered: deliveredSets };

  // ---- family siblings (bom mode) ----
  const fam = !isMo && resolvedBom ? groupKey(resolvedBom.toUpperCase()) : "";
  const siblings = isMo
    ? []
    : [...new Set([...masterRows.map((r) => r.bom), ...orders.map((o) => o.bom)])].filter((b) => b !== resolvedBom && groupKey(b.toUpperCase()) === fam).sort();

  // ---- the Close-out log's rows filed under these orders ----
  const closeout: TraceCloseoutRow[] = closeoutRows.map((r) => ({
    id: r.id, dateISO: toISODate(r.date), item: r.orderItem ?? "", product: r.product, closeoutMo: r.closeoutMo, qty: r.qty,
    status: r.status, done: isDoneStatus(r.status), doneAtISO: r.doneAt ? r.doneAt.toISOString() : null, fgCode: r.fgCode,
    by: r.recordedBy ?? null,
  }));

  return {
    scope: isMo ? "mo" : "bom",
    key: isMo ? mo : bom,
    bom: resolvedBom,
    exists: rows.length > 0 || paperRows.length > 0 || orders.length > 0,
    members,
    kva: members.find((m) => m.kva)?.kva ?? null,
    rating: members.find((m) => m.rating)?.rating ?? null,
    anyUrgent: members.some((m) => m.urgent),
    siblings,
    pipeline,
    requiredSets,
    completeSets,
    deliveredSets,
    stageSets,
    orders: orders.map((o) => ({
      id: o.id, planNo: o.planNo, planLabel: planLabel(o.planNo), mo: o.mo, description: o.description,
      item: o.item, requiredQty: o.requiredQty, plannerBalance: o.plannerBalance ?? null, targetQty: o.targetQty,
      remark: (o.remark ?? "").trim(),
    })),
    // the papers by day (the screen shows the newest first); the lines no paper made (the opening, what a later stage
    // or the MTR carries) have no day and come first
    ledger: paperRows
      .map((r, i) => ({ id: i + 1, dateISO: r.day === null ? "" : isoOf(r.day), dept: r.stage, item: r.part, qty: r.qty, partsNo: r.partsNo, pieces: r.pieces, machine: r.machine, source: r.source, mo: r.mo }))
      .sort((a, b) => a.dateISO.localeCompare(b.dateISO)),
    orderPlans: [...new Set(orders.map((o) => o.planNo))].sort((a, b) => a - b).map(planLabel),
    closeout,
  };
}
