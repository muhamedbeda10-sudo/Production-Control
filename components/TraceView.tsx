"use client";

import { formatDate, formatDateTime, formatFigure, formatQty } from "@/lib/domain/format";
import { useSyncExternalStore } from "react";
import Link from "next/link";
import {
  Star, FileText,
  ScrollText, Boxes, CalendarRange, ListTree,
} from "lucide-react";
import { IconTag, Badge, STATUS_TONE } from "@/components/Badge";
import { TraceMap } from "@/components/OrderParts";
import { StageCell } from "@/components/TraceCells";
import { isCancelledStatus } from "@/lib/domain/closeout";
import type { TraceResult, TraceCloseoutRow } from "@/lib/server/trace";
import { traceHref } from "@/lib/domain/links";
import { deptLabel } from "@/lib/domain/terms";
import { Soi } from "@/components/ui";
import { SheetButton, useSheet, TableFrame } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { OrderShell, type OrderFrame, type OrderPanel } from "@/components/flow/OrderShell";
import { dayHref } from "@/lib/domain/pageDay";
import { DayText } from "@/components/DateText";
import { LEDGER_KIND_HINT, LEDGER_NO_PAPER, type LedgerKind } from "@/lib/domain/traceLedger";

/* ============================================================================
   One order's (or one BoM's) record of the transformers (#1172, #1256): the page's frame is components/flow/OrderShell
   (its name, figures and what finishes it), and here are the records its buttons open: the papers, the orders with their
   plan rows, the parts map and the closing rows. Every figure comes from lib/server/trace (the engine's); a trace counts
   sets and items, never pieces added up across items.
   ========================================================================== */

const onHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};

/** The records a button of the order's page opens, the same words on every line. */
export const PANEL_LOOK = {
  orders: { icon: <CalendarRange size={15} aria-hidden />, title: "The orders and their plan rows" },
  papers: { icon: <ScrollText size={15} aria-hidden />, title: "The papers counted on it, then what no paper made, then its extra work" },
  map: { label: "Parts map", icon: <ListTree size={15} aria-hidden />, title: "The BoM's parts map: its papers count parts by these lines" },
  closeout: { label: "Closing rows", icon: <Boxes size={15} aria-hidden />, title: "Its closing rows, waiting or closed on the ERP" },
} as const;
export const papersLabel = (n: number) => `${formatFigure(n)} paper${n === 1 ? "" : "s"}`;
export const ordersLabel = (scope: "mo" | "bom", n: number) => (scope === "bom" ? `${formatFigure(n)} order${n === 1 ? "" : "s"}` : "Plan rows");

export function TraceView({ t, frame, closeout = true, noPartsMap = false, canEditMap = false, facts = "" }: {
  t: TraceResult; frame: OrderFrame;
  /** What the plan says of the order (rating, SOI, customer, fins…), one line. */
  facts?: string;
  /** The person may see and fix the parts maps (matrix partsMap.edit): the Parts map button. */
  canEditMap?: boolean;
  /** The BOM has no Parts Map lines: its Parts # papers make no units (#268). */
  noPartsMap?: boolean;
  /** Whether the person sees the Close-out log: its button is theirs only then. */
  closeout?: boolean;
}) {
  // a link that names a record (#on-closeout) opens on it, until another is picked here
  const hash = useSyncExternalStore(onHash, () => window.location.hash, () => "");
  const hasCloseout = closeout && t.closeout.length > 0;
  const trace = (target: { mo?: string | null; bom?: string | null }) => dayHref(traceHref({ ...target, line: "TR" }), frame.d);
  const open = t.members.some((m) => m.status === "open");
  const panels: OrderPanel[] = [
    { key: "papers", ...PANEL_LOOK.papers, label: papersLabel(t.ledger.length), body: <Ledger t={t} /> },
    { key: "orders", ...PANEL_LOOK.orders, label: ordersLabel(t.scope, t.members.length), body: <Orders t={t} trace={trace} /> },
    ...(canEditMap && t.bom ? [{ key: "map", ...PANEL_LOOK.map, body: <TraceMap key={`TR|${t.bom}`} line="TR" bom={t.bom} /> }] : []),
    ...(hasCloseout ? [{ key: "closeout", ...PANEL_LOOK.closeout, body: <OnCloseout rows={t.closeout} /> }] : []),
  ];
  return (
    // an order known from the papers alone has no plan to draw: it opens on its Papers
    <OrderShell key={`${t.scope}|${t.key}|${hash}`} frame={frame} name={t.key} panels={panels} start={hash === "#on-closeout" && hasCloseout ? "closeout" : t.members.length ? null : "papers"}
      sub={<>{t.scope === "mo" && t.bom && <Link href={trace({ bom: t.bom })} className="fl-link" title="Every order of this BoM">{t.bom}</Link>}{t.scope === "bom" && `${formatFigure(t.members.length)} order${t.members.length === 1 ? "" : "s"}`}{t.kva && `, ${t.kva} kVA`}{facts && `, ${facts}`}</>}
      marks={(!open || t.anyUrgent || noPartsMap || t.members.some((m) => m.priority)) && <>
        {t.members.length > 0 && !open && <Chip tone="muted">Closed</Chip>}
        {t.anyUrgent && <IconTag kind="urgent" />}
        {noPartsMap && <IconTag kind="notLinked" label="No parts map" title={`No parts map for ${t.bom}: its Parts # papers are counted as pieces, never as units. Add it on its Parts map`} />}
        {t.members.some((m) => m.priority) && <Badge tone="warning" icon={<Star size={11} />}>Priority</Badge>}
      </>} />
  );
}

type MemberRow = TraceResult["members"][number];
const MEMBER_COLS: SheetCols<MemberRow> = {
  mo: (r) => r.mo, soi: (r) => r.soi, months: (r) => r.months.join(", ") || null, qty: (r) => r.planQty, complete: (r) => r.complete, status: (r) => r.status,
};

/** The orders: each MO with its quantity, the sets it completed and its status; the plan rows it was planned in under
 *  them; the BoM's family beside. */
function Orders({ t, trace }: { t: TraceResult; trace: (target: { mo?: string | null; bom?: string | null }) => string }) {
  const sheet = useSheet(t.members, MEMBER_COLS);
  return (
    <div className="space-y-3">
      <Card title="Orders" sub={t.siblings.length ? undefined : t.orderPlans.join(" · ") || undefined} actions={t.siblings.length > 0 && (
        <span className="flex flex-wrap items-center gap-x-2 text-xs"><span className="text-muted">Family</span>
          {t.siblings.map((s) => <Link key={s} href={trace({ bom: s })} className="text-brand-ink font-semibold hover:underline ltr">{s}</Link>)}
        </span>
      )}>
        <TableFrame sheet={sheet}>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left">
                <th className="px-3 py-2">MO<SheetButton col="mo" name="MO" /></th>
                <th className="px-3 py-2">SOI<SheetButton col="soi" name="SOI" /></th>
                <th className="px-3 py-2">Plan months<SheetButton col="months" name="Plan months" /></th>
                <th className="px-3 py-2 text-right">Qty<SheetButton col="qty" name="Qty" /></th>
                <th className="px-3 py-2 text-center" title="Complete sets of the order's quantity">Complete<SheetButton col="complete" name="Complete" /></th>
                <th className="px-3 py-2 text-center">Status<SheetButton col="status" name="Status" /></th>
              </tr>
            </thead>
            <tbody>
              {t.members.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted"><div className="dt-note">No plan order carries this code: only recorded papers.</div></td></tr>}
              {sheet.rows.map((m) => (
                <tr key={m.mo} className={`border-t border-border/40 ${m.status === "closed" ? "opacity-60" : ""}`}>
                  <td className="px-3 py-1.5 font-bold whitespace-nowrap ltr">
                    <Link href={trace({ mo: m.mo })} className="text-brand-ink hover:underline">{m.mo}</Link>
                    {m.urgent && <IconTag kind="urgent" className="ms-1" />}{m.priority && <IconTag kind="priority" className="ms-1" />}
                  </td>
                  <td className="px-3 py-1.5"><Soi soi={m.soi} /></td>
                  <td className="px-3 py-1.5 text-xs text-muted whitespace-nowrap">{m.months.join(", ") || "—"}</td>
                  <td className="px-3 py-1.5 text-right tabnum font-bold">{m.planQty}</td>
                  <StageCell done={m.complete} of={m.planQty} />
                  <td className="px-3 py-1.5 text-center">{m.status === "closed" ? <Chip tone="muted">Closed</Chip> : <Chip tone="ok">Open</Chip>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      </Card>
      <PlanOrders t={t} />
    </div>
  );
}

/** A Ledger line's tint by where it comes from (#1156): a line no paper made, or extra work, reads apart from the papers. */
export const ledgerRowClass = (kind: LedgerKind) => (kind === "paper" ? "" : kind === "extra" ? "bg-warn-bg/30" : "bg-surface-2/60 text-muted");

/** A Ledger line's day: the paper's, or "No paper" on a line no paper made; extra work marked Extra. */
export function LedgerWhen({ kind, dateISO }: { kind: LedgerKind; dateISO: string }) {
  if (kind === "noPaper" || !dateISO) return <span className="text-muted italic" title={LEDGER_KIND_HINT.noPaper}>{LEDGER_NO_PAPER}</span>;
  return <span className="inline-flex items-center gap-1.5"><DayText day={dateISO} />{kind === "extra" && <Badge tone="warning" title={LEDGER_KIND_HINT.extra}>Extra</Badge>}</span>;
}

/** A Ledger line's units: what it counted toward the order's figure; extra work's quantity counts nowhere. */
export function LedgerQty({ kind, qty }: { kind: LedgerKind; qty: number }) {
  if (kind === "extra") return <span className="tabnum text-muted" title="Not counted in the order's figures">({formatQty(qty)})</span>;
  return (
    <span className={`inline-block min-w-9 rounded-md px-1.5 py-0.5 font-bold tabnum text-xs ${qty < 0 ? "bg-bad-bg text-bad-fg" : qty === 0 ? "text-muted" : "bg-brand-light text-brand-ink"}`}>
      {qty > 0 ? `+${qty}` : qty}
    </span>
  );
}

/* ============================== records (tabbed) ============================== */

type LedgerRow = TraceResult["ledger"][number];
type PlanOrderRow = TraceResult["orders"][number];

// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
const LEDGER_COLS: SheetCols<LedgerRow> = {
  date: { get: (r) => r.dateISO, text: (v) => (typeof v === "string" && v ? formatDate(v) : LEDGER_NO_PAPER) },
  mo: (r) => r.mo,
  stage: { get: (r) => r.dept, text: (v) => (typeof v === "string" ? deptLabel(v) : "") },
  machine: (r) => r.machine || null,
  item: (r) => r.item,
  partsNo: (r) => r.partsNo || null,
  pieces: (r) => r.pieces,
  qty: (r) => r.qty,
  source: (r) => r.source,
};
const ORDER_COLS: SheetCols<PlanOrderRow> = {
  plan: (r) => r.planLabel,
  mo: (r) => r.mo,
  description: (r) => r.description,
  item: (r) => r.item,
  required: (r) => r.requiredQty,
  balance: (r) => r.plannerBalance,
  target: (r) => r.targetQty,
  remark: (r) => r.remark || null,
};
const CLOSEOUT_COLS: SheetCols<TraceCloseoutRow> = {
  date: { get: (r) => r.dateISO, text: (v) => (typeof v === "string" ? formatDate(v) : "") },
  item: (r) => r.item || r.product,
  closeoutMo: (r) => r.closeoutMo || null,
  fgCode: (r) => r.fgCode || null,
  qty: (r) => r.qty,
  status: (r) => r.status,
  closedOn: { get: (r) => r.doneAtISO, text: (v) => (typeof v === "string" ? formatDateTime(v) : "") },
  by: (r) => r.by,
};

/** Every record the floor wrote for it, newest first. */
function Ledger({ t }: { t: TraceResult }) {
  // the papers newest first, then what no paper made, then extra work (lib/domain/traceLedger.ts, ordered on the server)
  const ledger = t.ledger;
  const ledgerSheet = useSheet(ledger, LEDGER_COLS);
  // a code's page spans several orders: each record says which
  const byOrder = t.scope === "bom";
  // papers written by Parts # (#453): the part numbers and the pieces each paper wrote, beside the units it counted
  const hasParts = t.ledger.some((l) => l.partsNo);
  // recording is per machine (#475): the machine each paper names
  const hasMachine = t.ledger.some((l) => l.machine);
  const span = 5 + (byOrder ? 1 : 0) + (hasParts ? 2 : 0) + (hasMachine ? 1 : 0);
  return (
    <Card title="Papers" sub="the papers counted on it, then what no paper made (opening, a later stage done), then its extra work: an item's counted rows of a stage add up to its figure">
        <TableFrame sheet={ledgerSheet}>
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="text-left">
                <th className="px-4 py-2 font-bold">Date<SheetButton col="date" name="Date" /></th>
                {byOrder && <th className="px-3 py-2 font-bold">MO<SheetButton col="mo" name="MO" /></th>}
                <th className="px-3 py-2 font-bold">Stage<SheetButton col="stage" name="Stage" /></th>
                {hasMachine && <th className="px-3 py-2 font-bold" title="The machine the paper names">Machine<SheetButton col="machine" name="Machine" /></th>}
                <th className="px-3 py-2 font-bold text-center">Item<SheetButton col="item" name="Item" /></th>
                {hasParts && <th className="px-3 py-2 font-bold text-center" title="The Parts # the paper wrote">Parts #<SheetButton col="partsNo" name="Parts #" /></th>}
                {hasParts && <th className="px-3 py-2 font-bold text-center" title="The pieces the paper wrote">Pieces<SheetButton col="pieces" name="Pieces" /></th>}
                <th className="px-3 py-2 font-bold text-center" title="Units it counted toward the order's figure">Qty<SheetButton col="qty" name="Qty" /></th><th className="px-3 py-2 font-bold pr-4">Source<SheetButton col="source" name="Source" /></th>
              </tr>
            </thead>
            <tbody>
              {ledger.length === 0 && (
                <tr><td colSpan={span} className="p-8 text-center text-muted"><div className="dt-note">No records yet.</div></td></tr>
              )}
              {ledgerSheet.rows.map((l, i) => (
                <tr key={l.id} className={`border-b border-border/30 last:border-0 hover:bg-brand-light/25 transition-colors ${ledgerRowClass(l.kind) || (i % 2 ? "bg-brand-light/[0.06]" : "")}`}>
                  <td className="px-4 py-1.5 whitespace-nowrap tabnum text-muted"><LedgerWhen kind={l.kind} dateISO={l.dateISO} /></td>
                  {byOrder && (
                    <td className="px-3 py-1.5 text-xs whitespace-nowrap ltr">
                      <Link href={traceHref({ mo: l.mo, line: "TR" })} className="text-brand-ink hover:underline">{l.mo}</Link>
                    </td>
                  )}
                  <td className="px-3 py-1.5">{deptLabel(l.dept)}</td>
                  {hasMachine && <td className="px-3 py-1.5 text-xs whitespace-nowrap">{l.machine || "—"}</td>}
                  <td className="px-3 py-1.5 text-center font-bold">{l.item}</td>
                  {hasParts && <td className="px-3 py-1.5 text-center tabnum">{l.partsNo || "—"}</td>}
                  {hasParts && <td className="px-3 py-1.5 text-center tabnum">{l.partsNo && l.pieces !== null ? formatQty(l.pieces) : "—"}</td>}
                  <td className="px-3 py-1.5 text-center"><LedgerQty kind={l.kind} qty={l.qty} /></td>
                  <td className="px-3 py-1.5 pr-4 text-xs text-muted">{l.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
    </Card>
  );
}

/** The plans it was planned in, a row an order and item. */
function PlanOrders({ t }: { t: TraceResult }) {
  // the plan rows name an MO; its SOI already sits on the order's card
  const soiOfMo = (mo: string) => t.members.find((m) => m.mo === mo)?.soi ?? null;
  const orderSheet = useSheet(t.orders, ORDER_COLS);
  return (
    <Card title="Plan rows" sub={t.orderPlans.length ? t.orderPlans.join(" · ") : undefined}>
        <TableFrame sheet={orderSheet}>
          <table className="w-full text-sm border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="text-left">
                <th className="px-4 py-2.5 font-bold">Plan<SheetButton col="plan" name="Plan" /></th><th className="px-3 py-2.5 font-bold">MO<SheetButton col="mo" name="MO" /></th>
                <th className="px-3 py-2.5 font-bold" title="Sales order item">SOI</th>
                <th className="px-3 py-2.5 font-bold">Description<SheetButton col="description" name="Description" /></th><th className="px-3 py-2.5 font-bold text-center">Item<SheetButton col="item" name="Item" /></th>
                <th className="px-3 py-2.5 font-bold text-center">Required<SheetButton col="required" name="Required" /></th><th className="px-3 py-2.5 font-bold text-center">Planner balance<SheetButton col="balance" name="Planner balance" /></th>
                <th className="px-3 py-2.5 font-bold text-center">Target<SheetButton col="target" name="Target" /></th><th className="px-3 py-2.5 font-bold pr-4">Remark<SheetButton col="remark" name="Remark" /></th>
              </tr>
            </thead>
            <tbody>
              {t.orders.length === 0 && (
                <tr><td colSpan={9} className="p-10 text-center text-muted"><div className="dt-note">
                  <FileText size={24} className="mx-auto mb-1" aria-hidden />Not in any imported plan.
                </div></td></tr>
              )}
              {orderSheet.rows.map((o, i) => (
                <tr key={o.id} className={`border-b border-border/30 last:border-0 hover:bg-brand-light/25 transition-colors ${i % 2 ? "bg-brand-light/[0.06]" : ""}`}>
                  <td className="px-4 py-2 font-bold text-xs whitespace-nowrap">{o.planLabel}</td>
                  <td className="px-3 py-2 text-xs">{o.mo}</td>
                  <td className="px-3 py-2"><Soi soi={soiOfMo(o.mo)} /></td>
                  <td className="px-3 py-2 text-xs text-muted max-w-56 truncate" title={o.description ?? ""}>{o.description}</td>
                  <td className="px-3 py-2 text-center font-bold">{o.item}</td>
                  <td className="px-3 py-2 text-center tabnum font-bold">{o.requiredQty}</td>
                  <td className="px-3 py-2 text-center tabnum text-muted">{o.plannerBalance ?? "—"}</td>
                  <td className="px-3 py-2 text-center tabnum text-muted">{o.targetQty}</td>
                  <td className="px-3 py-2 pr-4 text-xs text-muted">{o.remark || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
    </Card>
  );
}

/* ============================ building blocks ============================ */

function Card({ title, sub, actions, children }: { title: string; sub?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-card bg-surface border border-frame overflow-hidden">
      <div className="px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/40">
        <h2 className="text-sm font-extrabold uppercase tracking-wide">{title}</h2>
        {sub && <span className="text-xs text-muted">{sub}</span>}
        {actions && <div className="ml-auto">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** What of this order reached the Close-out log: every row born from its
 *  closings (a transformer's deliveries — its painting / shot blast before
 *  24 Nov 2026 — an LV order's paintings), with the ERP's MO the clerk typed (the child
 *  MO), and whether it is closed. */
function OnCloseout({ rows }: { rows: TraceCloseoutRow[] }) {
  const sheet = useSheet(rows, CLOSEOUT_COLS);
  // a cancelled row holds nothing: it is neither closed nor still to close
  const live = rows.filter((r) => !isCancelledStatus(r.status));
  const total = live.reduce((n, r) => n + r.qty, 0);
  const closed = live.filter((r) => r.done).reduce((n, r) => n + r.qty, 0);
  const needMo = live.filter((r) => !r.closeoutMo.trim() && !r.done).length;
  // per component: closed of booked
  const byItem = new Map<string, { qty: number; closed: number }>();
  for (const r of live) {
    const k = r.item || r.product;
    const v = byItem.get(k) ?? { qty: 0, closed: 0 };
    v.qty += r.qty;
    if (r.done) v.closed += r.qty;
    byItem.set(k, v);
  }
  return (
    <section id="on-closeout" className="rounded-card bg-surface border border-frame overflow-hidden scroll-mt-28">
      <div className="px-3 py-2 border-b border-border/40 flex flex-wrap items-center gap-x-3 gap-y-1">
        <div>
          <h2 className="text-sm font-extrabold uppercase tracking-wide">On Close-out</h2>
        </div>
        {rows.length > 0 && (
          <div className="ms-auto flex flex-wrap items-center gap-1.5">
            {[...byItem.entries()].map(([k, v]) => (
              <Chip key={k} tone={v.closed >= v.qty ? "ok" : "muted"}>{k} {v.closed}/{v.qty}</Chip>
            ))}
            <Chip tone={closed >= total ? "ok" : "warn"}>closed {closed}/{total}</Chip>
            {needMo > 0 && <Chip tone="bad">{needMo} need an MO</Chip>}
          </div>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted text-center">No closing row yet.</p>
      ) : (
        <TableFrame sheet={sheet}>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-left">
                <th className="px-4 py-2">Date<SheetButton col="date" name="Date" /></th>
                <th className="px-4 py-2">Item<SheetButton col="item" name="Item" /></th>
                <th className="px-4 py-2">ERP MO<SheetButton col="closeoutMo" name="ERP MO" /></th>
                <th className="px-4 py-2">FG-CODE<SheetButton col="fgCode" name="FG-CODE" /></th>
                <th className="px-4 py-2 text-end">Qty<SheetButton col="qty" name="Qty" /></th>
                <th className="px-4 py-2">Status<SheetButton col="status" name="Status" /></th>
                <th className="px-4 py-2">Closed on<SheetButton col="closedOn" name="Closed on" /></th>
                <th className="px-4 py-2">By<SheetButton col="by" name="By" /></th>
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((r) => (
                <tr key={r.id} className="border-t border-border/40 hover:bg-brand-light/20">
                  <td className="px-4 py-2 tabnum ltr whitespace-nowrap">{formatDate(r.dateISO)}</td>
                  <td className="px-4 py-2 whitespace-nowrap"><b>{r.item || "—"}</b> <span className="text-muted text-xs">{r.product}</span></td>
                  <td className="px-4 py-2 ltr font-bold whitespace-nowrap select-all">{r.closeoutMo || (r.done ? <span className="text-muted font-normal" title="Closed with no ERP MO typed">—</span> : <IconTag kind="needsMo" />)}</td>
                  <td className="px-4 py-2 ltr text-xs text-muted whitespace-nowrap">{r.fgCode || "—"}</td>
                  <td className="px-4 py-2 text-end tabnum font-bold">{r.qty}</td>
                  <td className="px-4 py-2"><Chip tone={r.done ? "ok" : r.status === "Blocked" ? "bad" : r.status === "Cancelled" ? "muted" : "warn"}>{r.status}</Chip></td>
                  <td className="px-4 py-2 tabnum ltr whitespace-nowrap">{formatDateTime(r.doneAtISO)}</td>
                  <td className="px-4 py-2 text-xs text-muted whitespace-nowrap">{r.by ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
    </section>
  );
}


/** A status in the domain's words (ok / warn / bad / info / muted) as the kit's badge. */
function Chip({ tone, children }: { tone: keyof typeof STATUS_TONE; children: React.ReactNode }) {
  return <Badge tone={STATUS_TONE[tone]}>{children}</Badge>;
}


