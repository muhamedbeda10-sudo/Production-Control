"use client";

import { useMemo } from "react";
import Link from "next/link";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { LinePicker } from "@/components/LinePicker";
import { Kpi, KpiStrip } from "@/components/primitives";
import { EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { Meter } from "@/components/Meter";
import { formatDate, formatFigure, formatQty } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { LINE_WORD, type ProductLine } from "@/lib/domain/lines";
import type { SheetCols } from "@/lib/domain/sheet";
import type { ActiveBom, MapState } from "@/lib/tracking/bomMap";

// Trace's landing (#536, ADR 0063): every BoM active on the line now — an open MO on its plans, or on the weekly sheet in
// force — Delayed first, then those with parts holding the next unit back; each opens its map. Every figure is the
// server's (lib/tracking/bomMap.ts `activeBoms`); this filters and shows.

const STATE: Record<MapState, { tone: "success" | "danger" | "warning" | "neutral"; word: string }> = {
  done: { tone: "success", word: "Done" }, missing: { tone: "danger", word: "Missing" }, started: { tone: "warning", word: "In progress" }, idle: { tone: "neutral", word: "Not started" },
};
const STATES = [
  { value: "delayed", label: "Delayed" }, { value: "missing", label: "Missing parts" }, { value: "started", label: "In progress" },
  { value: "idle", label: "Not started" }, { value: "nomap", label: "No parts map" },
];
const COLS: SheetCols<ActiveBom> = {
  bom: (b) => b.bom, mos: (b) => b.openMos, done: (b) => b.complete, qty: (b) => b.qty, at: (b) => b.at || null,
  missing: (b) => b.missing, delayed: (b) => b.delayed, due: { get: (b) => b.due, text: (v) => (typeof v === "string" ? formatDate(v) : "") },
};

export function ActiveBoms({ line, boms, month, countedTo }: { line: ProductLine; boms: ActiveBom[]; month: string; countedTo: string | null }) {
  const [q, setQ] = useSavedFilter("trace.q");
  const [state, setState] = useSavedFilter("trace.state");
  const [plan, setPlan] = useSavedFilter("trace.plan");
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => boms.filter((b) => (!needle || b.bom.toLowerCase().includes(needle))
    && (!plan || (plan === "week" ? b.inWeek : b.inMonth))
    && (!state || (state === "delayed" ? b.delayed > 0 : state === "nomap" ? !b.hasMap : b.state === state))), [boms, needle, plan, state]);
  const sheet = useSheet(shown, COLS);
  const limit = useRowLimit(sheet.rows);
  const totals = useMemo(() => ({ delayed: boms.filter((b) => b.delayed).length, missing: boms.filter((b) => b.missing).length, noMap: boms.filter((b) => !b.hasMap).length }), [boms]);
  const reset = () => { setQ(""); setState(""); setPlan(""); };
  const active = !!(q || state || plan);

  return (
    <div className="flex flex-col gap-3">
      <FilterBar count={sheet.rows.length} total={boms.length} onReset={reset} hasActive={active}
        head={<>
          <LinePicker mode="route" />
          <SearchBox value={q} onChange={setQ} placeholder="Find a BoM…" settle />
        </>}
      >
        <FilterSelect label="State" value={state} onChange={setState} options={STATES} />
        <FilterSelect label="Plan" value={plan} onChange={setPlan} options={[{ value: "month", label: month }, ...(line === "TR" ? [{ value: "week", label: "Weekly sheet in force" }] : [])]} />
      </FilterBar>

      <KpiStrip label={`Active BoMs of the ${LINE_WORD[line]}`}>
        <Kpi label="Active BoMs" value={formatFigure(boms.length)} hint="A BoM with an open MO on the plans, or on the weekly sheet in force" />
        <Kpi label="Delayed" value={formatFigure(totals.delayed)} tone={totals.delayed ? "text-bad-fg" : ""} hint="BoMs with a Delayed MO" />
        <Kpi label="Missing parts" value={formatFigure(totals.missing)} tone={totals.missing ? "text-bad-fg" : ""} hint="BoMs with a part that holds the next whole unit back" />
        <Kpi label="No parts map" value={formatFigure(totals.noMap)} tone={totals.noMap ? "text-warn-fg" : ""} hint="Their Parts # papers make no units" />
        <Kpi label="Papers to" value={countedTo ? formatDate(countedTo) : "—"} />
      </KpiStrip>

      <TableFrame card sheet={sheet}>
        <table className="erp-table grid-lines w-full border-collapse log-table">
          <caption className="sr-only">Active BoMs of the {LINE_WORD[line]}</caption>
          <thead>
            <tr>
              <th scope="col">BoM<SheetButton col="bom" name="BoM" /></th>
              <th scope="col" className="max-sm:hidden">MOs<SheetButton col="mos" name="MOs" /></th>
              <th scope="col">Complete<SheetButton col="done" name="Complete" /></th>
              <th scope="col" className="max-sm:hidden" title="The earliest stage with work left">Now at<SheetButton col="at" name="Now at" /></th>
              <th scope="col" title="Parts that hold the next whole unit back">Missing<SheetButton col="missing" name="Missing" /></th>
              <th scope="col" className="max-sm:hidden">Delayed<SheetButton col="delayed" name="Delayed" /></th>
              <th scope="col" className="max-sm:hidden">Due<SheetButton col="due" name="Due" /></th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {limit.shown.length === 0 && <EmptyRow span={8}><TableEmpty title={`No active BoM of the ${LINE_WORD[line]}`} filtered={active} onClear={reset} /></EmptyRow>}
            {limit.shown.map((b) => (
              <tr key={b.bom}>
                <td className="log-code">
                  <Link className="text-brand-ink font-bold hover:underline ltr" href={traceHref({ bom: b.bom, line })} title={`The map of ${b.bom}`}>{b.bom}</Link>
                  <span className="ms-1 inline-flex gap-1">
                    {b.inWeek && <Badge tone="info" title="On the weekly sheet in force">Week</Badge>}
                    {!b.hasMap && <Badge tone="warning" title="No parts map: its Parts # papers make no units">No map</Badge>}
                  </span>
                </td>
                <td className="tabnum max-sm:hidden">{b.openMos}{b.mos > b.openMos && <span className="text-muted"> / {b.mos}</span>}</td>
                <td className="tabnum"><span className="font-semibold">{formatQty(b.complete)}</span><span className="text-muted">/{formatQty(b.qty)}</span><Meter size="sm" value={b.qty ? b.complete / b.qty : 0} label={`${b.bom} complete`} /></td>
                <td className="max-sm:hidden">{b.at || "—"}</td>
                <td className={`tabnum ${b.missing ? "text-bad-fg font-semibold" : "text-muted"}`}>{formatQty(b.missing)}</td>
                <td className={`tabnum max-sm:hidden ${b.delayed ? "text-bad-fg font-semibold" : "text-muted"}`}>{formatQty(b.delayed)}</td>
                <td className="tabnum whitespace-nowrap max-sm:hidden">{b.due ? formatDate(b.due) : "—"}</td>
                <td><Badge tone={b.delayed ? "danger" : STATE[b.state].tone}>{b.delayed ? "Delayed" : STATE[b.state].word}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      <MoreRows limit={limit} noun="BoMs" />
    </div>
  );
}
