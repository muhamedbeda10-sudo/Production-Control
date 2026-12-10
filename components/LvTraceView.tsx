"use client";

import Link from "next/link";
import { traceHref, trackerHref } from "@/lib/domain/links";
import { Soi } from "@/components/ui";
import { StageCell, TraceStat, TraceToolbar } from "@/components/TraceView";
import { STAGE_ICON } from "@/components/icons";
import { SheetButton, useSheet, TableFrame } from "@/components/DataTable";
import { LV_CHAIN, LV_PRESS, LV_STAGE_LABEL, LV_STAGE_SHORT, lvStageOf } from "@/lib/domain/lv";
import { mbPartName } from "@/lib/domain/meterBox";
import { PartPerBoxTag } from "@/components/PartPerBoxTag";
import type { SheetCols } from "@/lib/domain/sheet";
import { Fragment } from "react";
import type { LvTraceEvent, LvTraceResult } from "@/lib/server/lvTrace";
import { IconTag } from "@/components/Badge";
import { formatDate } from "@/lib/domain/format";
import { DayText } from "@/components/DateText";

// One LV panel order, or one panel code, through its whole life: the orders
// on the chain, the stages' totals, every ledger row that moved them, and
// the panels' /trace, laid out as the transformers' is. A meter box made part by part
// shows each part under its order.

// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
type MemberRow = LvTraceResult["members"][number];
const MEMBER_COLS: SheetCols<MemberRow> = {
  mo: (r) => r.mo,
  customer: (r) => r.customer,
  product: (r) => r.product,
  required: (r) => r.state.required,
  ...Object.fromEntries(LV_CHAIN.map((s) => [`stage:${s}`, (r: MemberRow) => lvStageOf(r.state, s)])),
  months: (r) => r.months.join(", ") || null,
  status: (r) => r.status,
  remarks: (r) => [r.remarks, r.materialsRemarks].filter(Boolean).join(" · ") || null,
};
const EVENT_COLS: SheetCols<LvTraceEvent> = {
  date: { get: (r) => r.dateISO, text: (v) => (typeof v === "string" ? formatDate(v) : "") },
  stage: (r) => r.stage,
  part: (r) => r.part,
  mo: (r) => r.mo,
  qty: (r) => r.qty,
  by: (r) => r.by,
  source: (r) => r.source,
  note: (r) => r.note,
};

export function LvTraceView({ t }: { t: LvTraceResult }) {
  const open = t.members.filter((m) => m.status === "open");
  const urgent = t.members.filter((m) => m.urgent).length;
  const delivered = t.pipeline.find((p) => p.stage === "Delivered")?.done ?? 0;
  const hasParts = t.timeline.some((e) => e.part);
  const members = useSheet(t.members, MEMBER_COLS);
  const events = useSheet(t.timeline, EVENT_COLS);

  return (
    <div className="space-y-3">
      <TraceToolbar scope={t.scope} name={t.key} line={t.line} back={trackerHref(0, undefined, t.line)}
        chips={<>
          {t.members.length > 0 && <span className={`pill ${open.length > 0 ? "pill-ok" : "pill-muted"}`}>{open.length > 0 ? "Open" : "Closed"}</span>}
          {urgent > 0 && <IconTag kind="urgent" />}
          {[...new Set(t.members.map((m) => m.product).filter(Boolean))].map((p) => <span key={p} className="pill pill-muted">{p}</span>)}
        </>}
      />

      <div className="kpi-strip kpi-strip-line" role="group" aria-label="The order in panels">
        <TraceStat label="Ordered" value={t.requiredPanels} sub={`panels · ${t.members.length} order${t.members.length === 1 ? "" : "s"}, ${open.length} open`} />
        <TraceStat label="Delivered" value={delivered} of={t.requiredPanels} sub="panels handed on" />
        <TraceStat label="Remaining" value={Math.max(0, t.requiredPanels - delivered)} sub="panels to deliver" tone={t.requiredPanels > delivered ? "text-warn-fg" : "text-ok-fg"} />
      </div>

      {/* the chain, over every order in scope: one row, a cell a stage */}
      <section className="rounded-xl bg-surface border overflow-hidden">
        <div className="px-3 py-2 border-b border-border/40 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-extrabold uppercase tracking-wide">Progress</h2>
          <span className="text-xs text-muted">panels through each stage</span>
        </div>
        <TableFrame enlarge={false}>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-muted border-b border-border/40">
                {t.pipeline.map((p) => {
                  const Icon = STAGE_ICON[p.stage];
                  return <th key={p.stage} className="px-3 py-2 text-right whitespace-nowrap" title={LV_STAGE_LABEL[p.stage]}><span className="inline-flex items-center gap-1.5">{Icon && <Icon size={13} aria-hidden />}{LV_STAGE_SHORT[p.stage]}</span></th>;
                })}
              </tr>
            </thead>
            <tbody>
              <tr>{t.pipeline.map((p) => <StageCell key={p.stage} done={p.done} of={p.required} strong />)}</tr>
            </tbody>
          </table>
        </TableFrame>
      </section>

      {/* the orders */}
      <TableFrame sheet={members} className="bg-surface border rounded-xl">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-brand-fill text-white text-left">
              <th className="p-2">MO<SheetButton col="mo" name="MO" /></th>
              <th className="p-2">SOI</th>
              <th className="p-2">Customer<SheetButton col="customer" name="Customer" /></th>
              <th className="p-2 text-center">Product<SheetButton col="product" name="Product" /></th>
              <th className="p-2 text-center">Required<SheetButton col="required" name="Required" /></th>
              {LV_CHAIN.map((s) => <th key={s} className="p-2 text-center">{LV_STAGE_SHORT[s]}<SheetButton col={`stage:${s}`} name={LV_STAGE_LABEL[s]} /></th>)}
              <th className="p-2">Months<SheetButton col="months" name="Months" /></th>
              <th className="p-2">Status<SheetButton col="status" name="Status" /></th>
              <th className="p-2">Remarks<SheetButton col="remarks" name="Remarks" /></th>
            </tr>
          </thead>
          <tbody>
            {t.members.length === 0 && <tr><td colSpan={13} className="p-4 text-center text-muted"><div className="dt-note">No panel order carries this code — only ledger rows.</div></td></tr>}
            {members.rows.map((m) => (
              <Fragment key={m.mo}>
              <tr className={`border-t ${m.status === "closed" ? "opacity-60" : ""}`}>
                <td className="p-2 font-bold whitespace-nowrap text-xs">
                  <Link href={traceHref({ mo: m.mo, line: t.line })} className="text-brand-ink hover:underline">{m.mo}</Link>
                  {m.urgent && <IconTag kind="urgent" className="ms-1" />}
                </td>
                <td className="p-2 whitespace-nowrap"><Soi soi={m.soi} /></td>
                <td className="p-2 text-xs">{m.customer ?? "—"}</td>
                <td className="p-2 text-center"><span className="pill pill-muted">{m.product ?? "—"}</span></td>
                <td className="p-2 text-center font-bold tabnum">{m.state.required}</td>
                {LV_CHAIN.map((s) => <td key={s} className="p-2 text-center tabnum">{lvStageOf(m.state, s)}</td>)}
                <td className="p-2 text-xs text-muted whitespace-nowrap">{m.months.join(", ") || "—"}</td>
                <td className="p-2"><span className={`pill ${m.status === "closed" ? "pill-muted" : "pill-ok"}`}>{m.status}</span></td>
                <td className="p-2 text-xs max-w-[16rem]">{[m.remarks, m.materialsRemarks].filter(Boolean).join(" · ") || <span className="text-muted">—</span>}</td>
              </tr>
              {/* a meter box's parts, each on its own chain — the box above stands where the slowest does */}
              {m.parts?.map((p) => (
                <tr key={p.item} className={`border-t text-xs ${m.status === "closed" ? "opacity-60" : ""}`}>
                  <td className="p-2 ps-6 text-muted whitespace-nowrap" colSpan={4}><span aria-hidden>↳ </span>{mbPartName(p.part, m.mbKind)}<PartPerBoxTag part={p.part} kind={m.mbKind} /></td>
                  <td className="p-2 text-center tabnum text-muted">{p.state.required}</td>
                  {LV_CHAIN.map((s) =>
                    // pressed after its punch: the cell is its two steps, as the tracker draws it
                    s === "Punching" && p.state.punched !== undefined ? (
                      <td key={s} className="stage-split tabnum">
                        <div className="stage-split-grid">
                          {([["Punching", p.state.punched], [LV_PRESS, p.state.punch]] as const).map(([step, v]) => (
                            <div key={step} className="stage-half" title={`${LV_STAGE_LABEL[step]}: ${v}`}>
                              <span className="stage-half-cap">{LV_STAGE_SHORT[step]}</span>
                              <span className="stage-half-val">{v}</span>
                            </div>
                          ))}
                        </div>
                      </td>
                    ) : (
                      <td key={s} className="p-2 text-center tabnum">{s === "Delivered" ? "" : lvStageOf(p.state, s)}</td>
                    )
                  )}
                  <td colSpan={3} />
                </tr>
              ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </TableFrame>

      {/* every ledger row, newest first */}
      <section className="bg-surface border rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b bg-surface-2/60">
          <h2 className="text-sm font-extrabold uppercase tracking-wide">Ledger</h2>
          <span className="text-xs text-muted tabnum">{t.ledgerCount} row{t.ledgerCount === 1 ? "" : "s"}</span>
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
                  {hasParts && <th className="p-2">Part<SheetButton col="part" name="Part" /></th>}
                  <th className="p-2">MO<SheetButton col="mo" name="MO" /></th>
                  <th className="p-2 text-center">Qty<SheetButton col="qty" name="Qty" /></th>
                  <th className="p-2">By<SheetButton col="by" name="By" /></th>
                  <th className="p-2">From<SheetButton col="source" name="From" /></th>
                  <th className="p-2">Note<SheetButton col="note" name="Note" /></th>
                </tr>
              </thead>
              <tbody>
                {events.rows.map((e, i) => (
                  <tr key={i} className={`border-t ${e.kind === "correction" ? "text-bad-fg" : ""}`}>
                    <td className="p-2 tabnum ltr whitespace-nowrap"><DayText day={e.dateISO} /></td>
                    <td className="p-2 font-semibold">{e.stage}</td>
                    {hasParts && <td className="p-2 text-xs whitespace-nowrap">{e.part ?? "—"}</td>}
                    <td className="p-2 text-xs whitespace-nowrap">{e.mo ?? "—"}</td>
                    <td className="p-2 text-center font-bold tabnum">{e.qty > 0 ? `+${e.qty}` : e.qty}</td>
                    <td className="p-2 text-xs">{e.by ?? "—"}</td>
                    <td className="p-2 text-xs text-muted">{e.source}</td>
                    <td className="p-2 text-xs text-muted">{e.note ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        )}
      </section>
    </div>
  );
}
