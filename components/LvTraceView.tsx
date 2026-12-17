"use client";

import Link from "next/link";
import { traceHref, trackerHref } from "@/lib/domain/links";
import { Soi } from "@/components/ui";
import { LedgerQty, LedgerWhen, StageCell, TraceStat, TraceToolbar, ledgerRowClass } from "@/components/TraceView";
import { STAGE_ICON } from "@/components/icons";
import { SheetButton, useSheet, TableFrame } from "@/components/DataTable";
import { LV_STAGE_LABEL, LV_STAGE_SHORT } from "@/lib/domain/lv";
import { mbPartName } from "@/lib/domain/meterBox";
import { lvTraceValue, type LvTraceCol } from "@/lib/domain/trackerView";
import { LEDGER_NO_PAPER } from "@/lib/domain/traceLedger";
import { LINE_UNIT } from "@/lib/domain/lines";
import { PartPerBoxTag } from "@/components/PartPerBoxTag";
import type { SheetCols } from "@/lib/domain/sheet";
import { Fragment, useMemo, useState } from "react";
import { ListTree, Puzzle, ScrollText } from "lucide-react";
import { Segmented } from "@/components/primitives";
import type { LvTraceEvent, LvTraceResult } from "@/lib/server/lvTrace";
import { Badge, IconTag } from "@/components/Badge";
import { OrderPartsButton } from "@/components/OrderPartsButton";
import { OrderPartsPanel } from "@/components/OrderParts";
import { BomMapPanel } from "@/components/BomMap";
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
  part: (r) => r.part,
  partsNo: (r) => r.partsNo || null,
  pieces: (r) => r.pieces,
  mo: (r) => r.mo,
  qty: (r) => r.qty,
  source: (r) => r.source,
};

export function LvTraceView({ t, canEditMap = false }: { t: LvTraceResult; /** May fix the line's parts maps from the Map tab (#536). */ canEditMap?: boolean }) {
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
  // the Map draws an order of the plans only: one known from the papers alone opens on its Ledger
  const [tab, setTab] = useState<"map" | "ledger" | "parts">(t.members.length ? "map" : "ledger");
  const cell = (v: number | null, key: string) => <td key={key} className="p-2 text-center tabnum">{v ?? <span className="text-muted" title="No such step">—</span>}</td>;

  return (
    <div className="space-y-3">
      <TraceToolbar scope={t.scope} name={t.key} line={t.line} back={trackerHref(0, undefined, t.line)}
        chips={<>
          {t.members.length > 0 && <Badge tone={open.length > 0 ? "success" : "neutral"}>{open.length > 0 ? "Open" : "Closed"}</Badge>}
          {urgent > 0 && <IconTag kind="urgent" />}
          {[...new Set(t.members.map((m) => m.product).filter(Boolean))].map((p) => <Badge key={p}>{p}</Badge>)}
        </>}
        end={<OrderPartsButton line={t.line} of={t.scope === "mo" ? { mo: t.key } : { bom: t.key }} />}
      />

      <div className="kpi-strip kpi-strip-line" role="group" aria-label="The order in panels">
        <TraceStat label="Ordered" value={whole.required} sub={`${units} · ${t.members.length} order${t.members.length === 1 ? "" : "s"}, ${open.length} open`} />
        <TraceStat label="Delivered" value={whole.delivered} of={whole.required} sub={`${units} handed on`} />
        <TraceStat label="Remaining" value={Math.max(0, whole.required - whole.delivered)} sub={`${units} to deliver`} tone={whole.required > whole.delivered ? "text-warn-fg" : "text-ok-fg"} />
      </div>

      {/* the stages over every order in scope: the whole (where its slowest part stands), then each part (#1156) */}
      <section className="rounded-card bg-surface border overflow-hidden">
        <div className="px-3 py-2 border-b border-border/40 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-extrabold uppercase tracking-wide">Progress</h2>
          <span className="text-xs text-muted">{units} through each stage{t.progress.parts.length > 0 && ": a whole one stands where its slowest part does"}</span>
        </div>
        <TableFrame enlarge={false}>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr>
                <th className="px-3 py-2 text-left">What</th>
                {t.cols.map((c) => {
                  const Icon = STAGE_ICON[c];
                  return <th key={c} className="px-3 py-2 text-center whitespace-nowrap" title={colName(c)}><span className="inline-flex items-center gap-1.5">{Icon && <Icon size={13} aria-hidden />}{colShort(c)}</span></th>;
                })}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t">
                <td className="px-3 py-1.5 font-bold whitespace-nowrap" title={t.progress.parts.length ? "Each order where its slowest part stands" : undefined}>{units}{t.progress.parts.length > 0 && <span className="text-xs text-muted font-normal"> · slowest part</span>}</td>
                {t.cols.map((c) => { const v = lvTraceValue(whole, c, true); return v === null ? <td key={c} /> : <StageCell key={c} done={v} of={whole.required} strong />; })}
              </tr>
              {t.progress.parts.map(({ part, state }) => (
                <tr key={part} className="border-t">
                  <td className="px-3 py-1.5 ps-6 whitespace-nowrap text-muted"><span aria-hidden>↳ </span>{mbPartName(part, t.members.find((m) => m.parts?.some((p) => p.part === part))?.mbKind ?? null)}</td>
                  {t.cols.map((c) => { const v = lvTraceValue(state, c); return v === null ? <td key={c} className="px-3 py-1.5 text-center text-muted" title="No such step">—</td> : <StageCell key={c} done={v} of={state.required} />; })}
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      </section>

      {/* the orders */}
      <TableFrame card sheet={members}>
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="text-left">
              <th className="p-2">MO<SheetButton col="mo" name="MO" /></th>
              <th className="p-2">SOI</th>
              <th className="p-2">Customer<SheetButton col="customer" name="Customer" /></th>
              <th className="p-2 text-center">Product<SheetButton col="product" name="Product" /></th>
              <th className="p-2 text-center">Required<SheetButton col="required" name="Required" /></th>
              {t.cols.map((c) => <th key={c} className="p-2 text-center" title={colName(c)}>{colShort(c)}<SheetButton col={`stage:${c}`} name={colName(c)} /></th>)}
              <th className="p-2">Months<SheetButton col="months" name="Months" /></th>
              <th className="p-2">Status<SheetButton col="status" name="Status" /></th>
              <th className="p-2">Remarks<SheetButton col="remarks" name="Remarks" /></th>
            </tr>
          </thead>
          <tbody>
            {t.members.length === 0 && <tr><td colSpan={8 + t.cols.length} className="p-4 text-center text-muted"><div className="dt-note">No panel order carries this code — only recorded papers.</div></td></tr>}
            {members.rows.map((m) => (
              <Fragment key={m.mo}>
              <tr className={`border-t ${m.status === "closed" ? "opacity-60" : ""}`}>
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
              {/* a meter box's parts, each on its own chain — the box above stands where the slowest does */}
              {m.parts?.map((p) => (
                <tr key={p.item} className={`border-t text-xs ${m.status === "closed" ? "opacity-60" : ""}`}>
                  <td className="p-2 ps-6 text-muted whitespace-nowrap" colSpan={4}><span aria-hidden>↳ </span>{mbPartName(p.part, m.mbKind)}<PartPerBoxTag part={p.part} kind={m.mbKind} /></td>
                  <td className="p-2 text-center tabnum text-muted">{p.state.required}</td>
                  {t.cols.map((c) => cell(lvTraceValue(p.state, c), c))}
                  <td colSpan={3} />
                </tr>
              ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </TableFrame>

      {/* the records: every ledger row, newest first, or each part made and left (#453), as the transformers' Trace */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
        <Segmented tabs label="Records" value={tab} onChange={setTab} options={[
          { value: "map", label: "Map — the BoM drawn down to each part", icon: <ListTree size={14} aria-hidden /> },
          { value: "ledger", label: "Ledger — the papers, then what no paper made, then extra work", icon: <ScrollText size={14} aria-hidden />, count: t.timeline.length },
          { value: "parts", label: "Parts — each part made, left and missing", icon: <Puzzle size={14} aria-hidden /> },
        ]} />
      </div>
      {tab === "map" ? <BomMapPanel key={`${t.line}|${t.scope}|${t.key}`} line={t.line} of={t.scope === "mo" ? { mo: t.key } : { bom: t.key }} canEdit={canEditMap} /> : tab === "parts" ? <OrderPartsPanel line={t.line} of={t.scope === "mo" ? { mo: t.key } : { bom: t.key }} /> : (
      <section className="bg-surface border rounded-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b bg-surface-2/60">
          <h2 className="text-sm font-extrabold uppercase tracking-wide">Ledger</h2>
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
                    {hasParts && <td className="p-2 text-xs whitespace-nowrap">{e.part ?? "—"}</td>}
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
