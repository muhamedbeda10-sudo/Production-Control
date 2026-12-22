"use client";

import Link from "next/link";
import { componentName } from "@/lib/domain/componentName";
import { traceHref } from "@/lib/domain/links";
import { Soi } from "@/components/ui";
import { LedgerQty, LedgerWhen, TAB_LOOK, TraceStat, TraceTabs, TraceToolbar, ledgerRowClass } from "@/components/TraceView";
import { STAGE_ICON } from "@/components/icons";
import { SheetButton, useSheet, TableFrame } from "@/components/DataTable";
import { LV_STAGE_LABEL, LV_STAGE_SHORT } from "@/lib/domain/lv";
import { lvTraceValue, type LvTraceCol } from "@/lib/domain/trackerView";
import { LEDGER_NO_PAPER } from "@/lib/domain/traceLedger";
import { LINE_UNIT } from "@/lib/domain/lines";
import type { SheetCols } from "@/lib/domain/sheet";
import { Fragment, useMemo, useState } from "react";
import type { LvTraceEvent, LvTraceResult } from "@/lib/server/lvTrace";
import { Badge, IconTag } from "@/components/Badge";
import { TraceMap, TraceProgress } from "@/components/OrderParts";
import { formatDate, formatQty } from "@/lib/domain/format";

// One LV panel order, or one panel code, through its whole life: the orders
// on the chain, the stages' totals, every ledger row that moved them, and
// the panels' /trace, laid out as the transformers' is. A meter box made part by part
// shows each part under its order.

// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
type MemberRow = LvTraceResult["members"][number];
/** A Trace column's head, as the Plan Tracker writes it. */
const colShort = (c: LvTraceCol) => (c === "Welding" ? "Weld" : LV_STAGE_SHORT[c]);
const colName = (c: LvTraceCol) => (c === "Welding" ? "Welding" : LV_STAGE_LABEL[c]);
const memberCols = (cols: readonly LvTraceCol[]): SheetCols<MemberRow> => ({
  mo: (r) => r.mo,
  customer: (r) => r.customer,
  product: (r) => r.product,
  required: (r) => r.state.required,
  ...Object.fromEntries(cols.map((c) => [`stage:${c}`, (r: MemberRow) => lvTraceValue(r.state, c, true)])),
  months: (r) => r.months.join(", ") || null,
  status: (r) => r.status,
  remarks: (r) => [r.remarks, r.materialsRemarks].filter(Boolean).join(" · ") || null,
});
const EVENT_COLS: SheetCols<LvTraceEvent> = {
  date: { get: (r) => r.dateISO, text: (v) => (typeof v === "string" && v ? formatDate(v) : LEDGER_NO_PAPER) },
  stage: (r) => r.stage,
  machine: (r) => r.machine || null,
  part: (r) => (r.part ? componentName(r.part) : r.part),
  partsNo: (r) => r.partsNo || null,
  pieces: (r) => r.pieces,
  mo: (r) => r.mo,
  qty: (r) => r.qty,
  source: (r) => r.source,
};

type Tab = "progress" | "orders" | "papers" | "map";

export function LvTraceView({ t, canEditMap = false }: { t: LvTraceResult; /** May see and fix the parts maps: the Parts map tab. */ canEditMap?: boolean }) {
  const open = t.members.filter((m) => m.status === "open");
  const urgent = t.members.filter((m) => m.urgent).length;
  const { whole } = t.progress, units = `${LINE_UNIT[t.line]}s`;
  const hasParts = t.timeline.some((e) => e.part);
  // papers written by Parts # (#453): the part numbers and the pieces each paper wrote
  const hasPartsNo = t.timeline.some((e) => e.partsNo);
  // recording is per machine (#475): the machine each paper names
  const hasMachine = t.timeline.some((e) => e.machine);
  const members = useSheet(t.members, useMemo(() => memberCols(t.cols), [t.cols]));
  const events = useSheet(t.timeline, EVENT_COLS);
  // an order known from the papers alone has no plan to draw: it opens on its Papers
  const [tab, setTab] = useState<Tab>(t.members.length ? "progress" : "papers");
  const of = t.scope === "mo" ? { mo: t.key } : { bom: t.key };
  const tabs: Tab[] = ["progress", "orders", "papers", ...(canEditMap && t.bom ? ["map" as const] : [])];
  const counts: Partial<Record<Tab, number>> = { orders: t.members.length, papers: t.timeline.length };
  const cell = (v: number | null, key: string) => <td key={key} className="p-2 text-center tabnum">{v ?? <span className="text-muted" title="No such step">—</span>}</td>;

  return (
    <div className="space-y-3">
      <TraceToolbar scope={t.scope} name={t.key}
        chips={<>
          {t.members.length > 0 && <Badge tone={open.length > 0 ? "success" : "neutral"}>{open.length > 0 ? "Open" : "Closed"}</Badge>}
          {urgent > 0 && <IconTag kind="urgent" />}
          {[...new Set(t.members.map((m) => m.product).filter(Boolean))].map((p) => <Badge key={p}>{p}</Badge>)}
        </>}
      />

      <div className="kpi-strip kpi-strip-line" role="group" aria-label="The order in panels">
        <TraceStat label="Ordered" value={whole.required} sub={`${units} · ${t.members.length} order${t.members.length === 1 ? "" : "s"}, ${open.length} open`} />
        <TraceStat label="Delivered" value={whole.delivered} of={whole.required} sub={`${units} handed on`} />
        <TraceStat label="Remaining" value={Math.max(0, whole.required - whole.delivered)} sub={`${units} to deliver`} tone={whole.required > whole.delivered ? "text-warn-fg" : "text-ok-fg"} />
      </div>

      <TraceTabs value={tab} onChange={setTab} options={tabs.map((k) => ({ value: k, ...TAB_LOOK[k], count: counts[k] }))} />
      {tab === "progress" && <TraceProgress key={`${t.line}|${t.scope}|${t.key}`} line={t.line} of={of} />}
      {tab === "map" && <TraceMap key={`${t.line}|${t.bom}`} line={t.line} bom={t.bom} />}

      {/* the orders, one row each with its stages (each where its slowest part stands); the parts are on Progress */}
      {tab === "orders" && <TableFrame card sheet={members}>
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left">
              <th className="p-2">MO<SheetButton col="mo" name="MO" /></th>
              <th className="p-2">SOI</th>
              <th className="p-2">Customer<SheetButton col="customer" name="Customer" /></th>
              <th className="p-2 text-center">Product<SheetButton col="product" name="Product" /></th>
              <th className="p-2 text-center">Required<SheetButton col="required" name="Required" /></th>
              {t.cols.map((c) => { const Icon = STAGE_ICON[c]; return <th key={c} className="p-2 text-center" title={colName(c)}><span className="inline-flex items-center gap-1">{Icon && <Icon size={13} aria-hidden />}{colShort(c)}</span><SheetButton col={`stage:${c}`} name={colName(c)} /></th>; })}
              <th className="p-2">Months<SheetButton col="months" name="Months" /></th>
              <th className="p-2">Status<SheetButton col="status" name="Status" /></th>
              <th className="p-2">Remarks<SheetButton col="remarks" name="Remarks" /></th>
            </tr>
          </thead>
          <tbody>
            {t.members.length === 0 && <tr><td colSpan={8 + t.cols.length} className="p-4 text-center text-muted"><div className="dt-note">No panel order carries this code — only recorded papers.</div></td></tr>}
            {members.rows.map((m) => (
              <Fragment key={m.mo}>
              <tr className={`trace-mo ${m.status === "closed" ? "opacity-60" : ""}`}>
                <td className="p-2 font-bold whitespace-nowrap text-xs">
                  <Link href={traceHref({ mo: m.mo, line: t.line })} className="text-brand-ink hover:underline">{m.mo}</Link>
                  {m.urgent && <IconTag kind="urgent" className="ms-1" />}
                </td>
                <td className="p-2 whitespace-nowrap"><Soi soi={m.soi} /></td>
                <td className="p-2 text-xs">{m.customer ?? "—"}</td>
                <td className="p-2 text-center"><Badge>{m.product ?? "—"}</Badge></td>
                <td className="p-2 text-center font-bold tabnum">{m.state.required}</td>
                {t.cols.map((c) => cell(lvTraceValue(m.state, c, true), c))}
                <td className="p-2 text-xs text-muted whitespace-nowrap">{m.months.join(", ") || "—"}</td>
                <td className="p-2"><Badge tone={m.status === "closed" ? "neutral" : "success"}>{m.status}</Badge></td>
                <td className="p-2 text-xs max-w-[16rem]">{[m.remarks, m.materialsRemarks].filter(Boolean).join(" · ") || <span className="text-muted">—</span>}</td>
              </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </TableFrame>}

      {tab === "papers" && (
      <section className="bg-surface border border-frame rounded-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b bg-surface-2/60">
          <h2 className="text-sm font-extrabold uppercase tracking-wide">Papers</h2>
          <span className="text-xs text-muted tabnum">{t.timeline.length} row{t.timeline.length === 1 ? "" : "s"}</span>
        </div>
        {t.timeline.length === 0 ? (
          <p className="text-sm text-muted p-4">Nothing recorded on this yet.</p>
        ) : (
          <TableFrame sheet={events}>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-muted text-xs">
                  <th className="p-2">Date<SheetButton col="date" name="Date" /></th>
                  <th className="p-2">Stage<SheetButton col="stage" name="Stage" /></th>
                  {hasMachine && <th className="p-2" title="The machine the paper names">Machine<SheetButton col="machine" name="Machine" /></th>}
                  {hasParts && <th className="p-2">Part<SheetButton col="part" name="Part" /></th>}
                  {hasPartsNo && <th className="p-2" title="The Parts # the paper wrote">Parts #<SheetButton col="partsNo" name="Parts #" /></th>}
                  {hasPartsNo && <th className="p-2 text-center" title="The pieces the paper wrote">Pieces<SheetButton col="pieces" name="Pieces" /></th>}
                  <th className="p-2">MO<SheetButton col="mo" name="MO" /></th>
                  <th className="p-2 text-center">Qty<SheetButton col="qty" name="Qty" /></th>
                  <th className="p-2">From<SheetButton col="source" name="From" /></th>
                </tr>
              </thead>
              <tbody>
                {events.rows.map((e, i) => (
                  <tr key={i} className={`border-t ${ledgerRowClass(e.kind)}`}>
                    <td className="p-2 tabnum ltr whitespace-nowrap"><LedgerWhen kind={e.kind} dateISO={e.dateISO} /></td>
                    <td className="p-2 font-semibold">{e.stage}</td>
                    {hasMachine && <td className="p-2 text-xs whitespace-nowrap">{e.machine || "—"}</td>}
                    {hasParts && <td className="p-2 text-xs whitespace-nowrap">{e.part ? componentName(e.part) : "—"}</td>}
                    {hasPartsNo && <td className="p-2 text-xs tabnum whitespace-nowrap">{e.partsNo || "—"}</td>}
                    {hasPartsNo && <td className="p-2 text-center tabnum">{e.partsNo && e.pieces !== null ? formatQty(e.pieces) : "—"}</td>}
                    <td className="p-2 text-xs whitespace-nowrap">{e.mo ?? "—"}</td>
                    <td className="p-2 text-center"><LedgerQty kind={e.kind} qty={e.qty} /></td>
                    <td className="p-2 text-xs text-muted">{e.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        )}
      </section>
      )}
    </div>
  );
}
