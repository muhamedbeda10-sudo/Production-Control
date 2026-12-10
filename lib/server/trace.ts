import "server-only";
import { prisma } from "@/lib/db";
import { getActiveLine, ledgerItemWhere } from "./line";
import type { MasterTrackerRow } from "@/lib/tracking/trackerRows";
import { engineTraceLines, engineTracker } from "./tracking";
import { isoOf } from "@/lib/tracking/days";
import type { TraceEntry } from "@/lib/tracking/placedLog";
import { ITEMS, isPaintExempt, type Item } from "@/lib/domain/constants";
import { groupKey } from "@/lib/domain/bom";
import { toISODate } from "@/lib/domain/dates";
import { isDoneStatus } from "@/lib/domain/closeout";
import { setsThrough, type TraceStage } from "@/lib/domain/traceSets";

// One project's whole life — the Trace page. Works on a single manufacturing
// order (mo) OR a whole code (bom). Everything is netted (negative corrections
// and returns included) and covers EVERY stage (Cut → Welding → Painting / Shot
// Blast → Delivered), not just the three production departments.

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

export type TraceEventKind = "output" | "correction" | "return" | "note";

export interface TraceEvent {
  ts: number; // sort key (ms)
  dateISO: string;
  kind: TraceEventKind;
  mo: string | null;
  dept?: string; // production stage / where a note was raised
  item?: string;
  qty?: number; // signed for output/correction, positive magnitude otherwise
  by?: string | null; // who recorded it (handover.createdBy)
  source?: string;
  text?: string; // note body
  photos?: string[];
  reason?: string; // return reason
  status?: string; // note / return status
  fromDept?: string; // return
  toDept?: string; // return
  corrected?: string | null; // bomRaw when the code was auto-fixed at entry
}

export interface TraceResult {
  scope: "mo" | "bom";
  key: string; // the mo or bom queried
  bom: string; // resolved BOM (same as key in bom mode)
  exists: boolean; // appears anywhere (orders / registry / ledger)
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
    remarks: string;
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
  // story + quality
  timeline: TraceEvent[]; // newest first
  openNotes: number;
  openReturns: number;
  contributors: { name: string; qty: number }[]; // Σ positive output per person
  // raw (secondary, collapsed in the UI)
  orders: {
    id: number; planNo: number; planLabel: string; mo: string; description: string | null;
    item: string; requiredQty: number; plannerBalance: number | null; targetQty: number; remark: string;
  }[];
  ledger: {
    id: number; dateISO: string; planNo: number; planLabel: string; dept: string;
    item: string; qty: number; source: string; by: string | null; corrected: string | null;
    /** The order the record was written against, when it says. */
    mo: string | null;
  }[];
  ledgerCount: number;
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
  /** Who recorded the closing the row was born from. */
  by: string | null;
}

/** The core's SHB on the Plan Tracker is never less than its plan Paint (its last plan stage, lib/tracking/oldTracker.ts):
 *  that rest is a line of its own, so the core's shot-blast lines add up to the Plan Tracker's too. */
function coreFinish(rows: readonly MasterTrackerRow[], lines: TraceEntry[]): TraceEntry[] {
  const extra = rows.flatMap((r): TraceEntry[] => {
    const mo = r.mo.toUpperCase();
    const placed = lines.filter((l) => l.mo.toUpperCase() === mo && l.part === "Core" && /^shot blast/i.test(l.stage)).reduce((t, l) => t + l.qty, 0);
    const rest = r.items.CF.eligible ? r.items.CF.shp - placed : 0;
    return rest > 0 ? [{ day: null, shift: "", stage: "Shot Blasting", part: "Core", mo: r.mo, qty: rest, kind: "carried", source: "Counted from the core's plan Paint (its last plan stage)", i: null }] : [];
  });
  return [...lines, ...extra];
}

const MONTHS = ["January","February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** `closeout`: read the order's rows on the Close-out log — false for whoever does not
 *  see the Close-out log, whose trace then carries none (and no On Close-out tab). */
export async function getTrace(scopeIn: { mo?: string; bom?: string }, opts: { closeout?: boolean } = {}): Promise<TraceResult> {
  const mo = (scopeIn.mo ?? "").trim();
  const bom = (scopeIn.bom ?? "").trim();
  const isMo = !!mo;
  const scope = isMo ? { mo } : { bom };

  const line = await getActiveLine(); // the trace stays inside the line on screen
  const [orders, handover, allBoms, masters, plans, notes, returns, masterRows] = await Promise.all([
    prisma.planOrder.findMany({ where: scope, orderBy: [{ planNo: "asc" }, { mo: "asc" }, { item: "asc" }] }),
    prisma.handoverEntry.findMany({ where: { ...scope, ...ledgerItemWhere(line) }, orderBy: [{ date: "asc" }, { id: "asc" }] }),
    isMo ? Promise.resolve([]) : prisma.planOrder.groupBy({ by: ["bom"] }),
    prisma.masterOrder.findMany({ where: { ...scope, line } }),
    prisma.plan.findMany(),
    prisma.queueNote.findMany({ where: scope, orderBy: { createdAt: "asc" } }),
    prisma.returnEntry.findMany({ where: scope, orderBy: { date: "asc" } }),
    // the Plan Tracker's own rows: the sheet's plans counted by the engine (09-12); the old registry only before it
    // a failed run is an error on the page, never the emptied old registry shown as zeros (D230)
    engineTracker().then((t) => t?.tr ?? []),
  ]);

  // ---- plan labels ("July 2026", "Setup balances", disambiguated) ----
  const planMonth = new Map(plans.map((p) => [p.planNo, `${MONTHS[p.startDate.getUTCMonth()]} ${p.startDate.getUTCFullYear()}`]));
  const monthCount = new Map<string, number>();
  for (const m of planMonth.values()) monthCount.set(m, (monthCount.get(m) ?? 0) + 1);
  const planLabel = (n: number) => {
    if (n === 0) return "Setup balances";
    const m = planMonth.get(n);
    if (!m) return `Plan ${n}`;
    return (monthCount.get(m) ?? 0) > 1 ? `${m} · P${n}` : m;
  };

  const inPlans = masterRows.filter((r) => (isMo ? r.mo.toUpperCase() === mo.toUpperCase() : r.bom.toUpperCase() === bom.toUpperCase()));
  const resolvedBom = inPlans[0]?.bom ?? masters[0]?.bom ?? orders[0]?.bom ?? handover[0]?.bom ?? bom;
  // the papers as the engine placed them on these orders, and where the rest of each figure comes from (audit LOG-5):
  // Trace's ledger adds up to the Plan Tracker's figures, stage by stage
  const paperRows = coreFinish(inPlans, await engineTraceLines(new Set([...inPlans.map((r) => r.mo.toUpperCase()), ...(isMo ? [mo.toUpperCase()] : [])]), "TX").catch(() => []));

  // ---- identity: the master order(s) in scope ----
  const completeOf = new Map(masterRows.map((r) => [r.mo, r.complete]));
  const members = (inPlans.length ? inPlans.map((r) => ({
      mo: r.mo, soi: r.soi, kva: r.kva, rating: r.rating, urgent: r.urgent, priority: r.priority, status: r.status,
      planQty: r.required, complete: r.complete, remarks: "", months: r.months,
    })) : masters
    .map((m) => ({
      mo: m.mo,
      soi: (m.soi ?? "").trim() || null,
      kva: m.kva,
      rating: m.rating,
      urgent: m.urgent,
      priority: m.priority,
      status: m.status,
      planQty: m.planQty,
      complete: completeOf.get(m.mo) ?? 0,
      remarks: (m.remarks ?? "").trim(),
      months: (m.months || m.source || "").split(",").map((s) => s.trim()).filter(Boolean),
    })))
    .sort((a, b) => (a.mo < b.mo ? -1 : 1));

  // ---- pipeline: reuse the master-tracker computation (capped, OSP-credited) ----
  const rows: MasterTrackerRow[] = inPlans.length ? inPlans : isMo
    ? masterRows.filter((r) => r.mo === mo)
    : masterRows.filter((r) => r.bom === resolvedBom);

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

  // ---- timeline: merge every kind of event, newest first ----
  const events: TraceEvent[] = [];
  for (const h of handover) {
    if (h.source === "return") continue; // shown as its ReturnEntry instead (with the reason)
    if (h.source === "split") continue; // the shot blast a pre-split painting row implied — not a record of its own
    events.push({
      ts: h.date.getTime(),
      dateISO: toISODate(h.date),
      kind: h.qty < 0 ? "correction" : "output",
      mo: h.mo ?? null,
      dept: h.dept,
      item: h.item,
      qty: h.qty,
      by: h.createdBy,
      source: h.source,
      corrected: h.bomRaw && h.bomRaw !== h.bom ? h.bomRaw : null,
    });
  }
  // the papers recorded (the Log): each row an output of its stage, on the order the engine placed it on
  for (const r of paperRows) {
    if (r.day === null || r.kind !== "paper") continue;
    const dateISO = isoOf(r.day);
    events.push({
      ts: Date.parse(dateISO) + (r.shift === "Night" ? 12 * 3_600_000 : 0), dateISO, kind: "output", mo: r.mo,
      dept: r.stage, item: r.part, qty: r.qty, by: null, source: r.source,
    });
  }
  for (const r of returns) {
    events.push({
      ts: r.date.getTime(),
      dateISO: toISODate(r.date),
      kind: "return",
      mo: r.mo ?? null,
      item: r.item,
      qty: r.qty,
      reason: r.reason,
      status: r.status,
      fromDept: r.fromDept,
      toDept: r.toDept,
    });
  }
  for (const n of notes) {
    events.push({
      ts: n.createdAt.getTime(),
      dateISO: toISODate(n.createdAt),
      kind: "note",
      mo: n.mo ?? null,
      dept: n.dept,
      item: n.item,
      text: n.text,
      photos: n.photos ? (JSON.parse(n.photos) as string[]) : [],
      status: n.status,
    });
  }
  events.sort((a, b) => b.ts - a.ts || 0);

  // ---- contributors (positive output per person) — supports productivity work ----
  const byPerson = new Map<string, number>();
  for (const h of handover) {
    if (h.qty <= 0 || !h.createdBy) continue;
    byPerson.set(h.createdBy, (byPerson.get(h.createdBy) ?? 0) + h.qty);
  }
  const contributors = [...byPerson.entries()].map(([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty);

  // ---- family siblings (bom mode) ----
  const fam = !isMo && resolvedBom ? groupKey(resolvedBom.toUpperCase()) : "";
  const siblings = isMo
    ? []
    : [...new Set(allBoms.map((b) => b.bom))].filter((b) => b !== resolvedBom && groupKey(b.toUpperCase()) === fam).sort();

  const remarksByMo = new Map(masters.map((m) => [m.mo, (m.remarks ?? "").trim()]));

  // ---- the Close-out log's rows born from these closings ----
  const itemOfLedger = new Map(handover.map((h) => [h.id, h.item]));
  // who recorded the closing — a row's own recordedBy is whoever changed it last
  const byOfLedger = new Map(handover.map((h) => [h.id, h.createdBy]));
  // with the rows filed under these orders with no closing behind them: a
  // Closed quantity typed on the Plan Tracker's Edit order, a Done row kept
  // after its closing was deleted — the Plan Tracker's Closed column counts them too
  const mosInScope = [...new Set(masters.map((m) => m.mo))];
  const closeoutRows = (handover.length || mosInScope.length) && opts.closeout !== false
    ? await prisma.closeoutEntry.findMany({
        where: { OR: [
          ...(handover.length ? [{ ledgerId: { in: handover.map((h) => h.id) } }] : []),
          ...(mosInScope.length ? [{ ledgerId: null, orderMo: { in: mosInScope } }] : []),
        ] },
        orderBy: [{ date: "asc" }, { id: "asc" }],
        select: { id: true, date: true, product: true, closeoutMo: true, qty: true, status: true, doneAt: true, fgCode: true, ledgerId: true, orderItem: true, recordedBy: true },
      })
    : [];
  const closeout: TraceCloseoutRow[] = closeoutRows.map((r) => ({
    id: r.id, dateISO: toISODate(r.date), item: (r.ledgerId !== null ? itemOfLedger.get(r.ledgerId) : r.orderItem) ?? "", product: r.product, closeoutMo: r.closeoutMo, qty: r.qty,
    status: r.status, done: isDoneStatus(r.status), doneAtISO: r.doneAt ? r.doneAt.toISOString() : null, fgCode: r.fgCode,
    by: (r.ledgerId !== null ? byOfLedger.get(r.ledgerId) : r.recordedBy) ?? null,
  }));

  return {
    scope: isMo ? "mo" : "bom",
    key: isMo ? mo : bom,
    bom: resolvedBom,
    exists: inPlans.length > 0 || paperRows.length > 0 || orders.length > 0 || masters.length > 0 || handover.length > 0,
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
    timeline: events,
    openNotes: notes.filter((n) => n.status === "open").length,
    openReturns: returns.filter((r) => r.status === "open").length,
    contributors,
    orders: orders.map((o) => ({
      id: o.id, planNo: o.planNo, planLabel: planLabel(o.planNo), mo: o.mo, description: o.description,
      item: o.item, requiredQty: o.requiredQty, plannerBalance: o.plannerBalance ?? null, targetQty: o.targetQty,
      remark: remarksByMo.get(o.mo) || "",
    })),
    // papers and the old Daily log together, by day (the screen shows the newest first); the lines no paper made (the
    // opening, what a later stage or the MTR carries) have no day and come last
    ledger: [
      ...paperRows.map((r, i) => ({
        id: -(i + 1), dateISO: r.day === null ? "" : isoOf(r.day), planNo: 0, planLabel: "Papers", dept: r.stage, item: r.part,
        qty: r.qty, source: r.source, by: null, corrected: null, mo: r.mo,
      })),
      ...handover.map((h) => ({
        id: h.id, dateISO: toISODate(h.date), planNo: h.planNo, planLabel: planLabel(h.planNo), dept: h.dept,
        item: h.item, qty: h.qty, source: h.source, by: h.createdBy, corrected: h.bomRaw && h.bomRaw !== h.bom ? h.bomRaw : null,
        mo: h.mo ?? null,
      })),
    ].sort((a, b) => a.dateISO.localeCompare(b.dateISO)),
    ledgerCount: paperRows.length + handover.length,
    orderPlans: [...new Set(orders.map((o) => o.planNo))].sort((a, b) => a - b).map(planLabel),
    closeout,
  };
}
