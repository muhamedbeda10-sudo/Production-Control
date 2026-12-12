"use client";

import { useMemo, useState } from "react";
import { FilterBar, IconToggle, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { Kpi, KpiStrip, Segmented } from "@/components/primitives";
import { EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { CircleSlash, History, Truck } from "lucide-react";
import { formatDate, formatPeriod, formatDateTime, formatFigure, formatQty } from "@/lib/domain/format";
import { PERIOD_PRESETS } from "@/lib/domain/dateSlicer";
import type { SheetCols } from "@/lib/domain/sheet";
import { mtrCounted, type MtrEntry } from "@/lib/tracking/mtrView";
import type { MtrRunView } from "@/lib/server/tracking";

// The MTR page (Beda 12-12, #456): the MTR rows of a period as the hourly sync stored them (ADR 0008), the gone ones
// marked (kept, counted nowhere), and the sync's last runs. Shows only: the engine counts the rows (Delivered on the
// Plan Tracker, Supplied to Area 2 on the Dashboard, the report's MTR tab).

const COLS: SheetCols<MtrEntry> = {
  date: { get: (r) => r.day || r.dateText, text: (v) => (typeof v === "string" && /^\d{4}-/.test(v) ? formatDate(v) : String(v ?? "")) },
  soi: (r) => r.soi || null,
  msn: (r) => r.msn || null,
  product: (r) => r.product || null,
  code: (r) => r.code || null,
  mtrNo: (r) => r.mtrNo || null,
  qty: (r) => r.qty,
  status: (r) => r.status || null,
  mo: (r) => r.mo || null,
};

/** A run's result in words and tone. */
function RunResult({ r }: { r: MtrRunView }) {
  const tone = r.result === "ok" ? "success" : r.result === "unchanged" ? "neutral" : "danger";
  const word = r.result === "ok" ? "Taken" : r.result === "unchanged" ? "No change" : r.result.startsWith("rejected:") ? `Refused: ${r.result.slice(9)}` : "Failed";
  return <Badge tone={tone} title={r.message ?? undefined}>{word}</Badge>;
}

export function MtrRowsView({ rows, runs, readAt, from, to, today, month, min, max, days }: {
  rows: MtrEntry[];
  runs: MtrRunView[];
  readAt: string | null;
  from: string;
  to: string;
  today: string;
  month: { label: string; from: string; to: string };
  min: string;
  max: string;
  days: string[];
}) {
  const [view, setView] = useState<"rows" | "runs">("rows");
  const [q, setQ] = useSavedFilter("mtr.q");
  const [gone, setGone] = useSavedToggle("mtr.gone");
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => rows.filter((r) => (gone ? r.gone : true)
    && (!needle || [r.soi, r.msn, r.product, r.code, r.mtrNo, r.mo, r.status].some((x) => x.toLowerCase().includes(needle)))), [rows, gone, needle]);
  const sheet = useSheet(shown, COLS);
  const limit = useRowLimit(sheet.rows);
  const [goneCount, pieces] = useMemo(() => [rows.filter((r) => r.gone).length, mtrCounted(rows)], [rows]);
  const period = formatPeriod(from, to);
  const last = runs[0];

  return (
    <>
      <FilterBar count={sheet.rows.length} total={rows.length} onReset={() => { setQ(""); setGone(false); }} hasActive={!!(q || gone)}
        head={<>
          <UrlDateSlicer inline encoding="fromTo" from={from} to={to} min={min} max={max} today={today} presets={PERIOD_PRESETS} defaultRange={month} marks={days} />
          <Segmented label="Show" value={view} onChange={setView} options={[
            { value: "rows", label: "MTR rows", icon: <Truck size={15} aria-hidden />, word: "Rows", count: rows.length },
            { value: "runs", label: "Sync runs: the hourly pulls from the sheet", icon: <History size={15} aria-hidden />, word: "Sync runs", count: runs.length },
          ]} />
          <SearchBox value={q} onChange={setQ} placeholder="Search SOI, MSN, product, MTR#, MO…" settle />
        </>}
      >
        <IconToggle label="Gone from the sheet only (kept, not counted)" icon={CircleSlash} pressed={gone} onClick={() => setGone(!gone)} count={goneCount} />
      </FilterBar>

      <KpiStrip label={`MTR · ${period}`}>
        <Kpi label="MTR rows" value={formatFigure(rows.length - goneCount)} hint="The sheet's rows in the period, the gone ones left out" />
        <Kpi label="Pieces on the rows" value={formatQty(pieces)} hint="SF01 → PF01: the rows' quantities added up (the figures count them per order on the Dashboard)" />
        <Kpi label="Gone from the sheet" value={formatFigure(goneCount)} hint="Kept in the app, not counted" tone={goneCount ? "text-warn-fg" : ""} />
        <Kpi label="Last read from the sheet" value={readAt ? formatDateTime(readAt) : "Never"} hint="When the rows of the last sync taken were read" tone={readAt ? "" : "text-warn-fg"} />
        <Kpi label="Last sync" value={last ? formatDateTime(last.at) : "None yet"}>{last && <RunResult r={last} />}</Kpi>
      </KpiStrip>

      {view === "rows" ? (
        <>
          <TableFrame card sheet={sheet}>
            <table className="erp-table grid-lines w-full border-collapse log-table">
              <caption className="sr-only">The MTR rows, {period}</caption>
              <thead>
                <tr>
                  <th scope="col">Date<SheetButton col="date" name="Date" /></th>
                  <th scope="col">SOI<SheetButton col="soi" name="SOI" /></th>
                  <th scope="col" className="max-sm:hidden">MSN<SheetButton col="msn" name="MSN" /></th>
                  <th scope="col">Product<SheetButton col="product" name="Product" /></th>
                  <th scope="col" className="max-sm:hidden">Code<SheetButton col="code" name="Code" /></th>
                  <th scope="col" className="max-sm:hidden">MTR #<SheetButton col="mtrNo" name="MTR #" /></th>
                  <th scope="col">Qty<SheetButton col="qty" name="Qty" /></th>
                  <th scope="col" className="max-sm:hidden">Status<SheetButton col="status" name="Status" /></th>
                  <th scope="col" className="max-sm:hidden">MO<SheetButton col="mo" name="MO" /></th>
                </tr>
              </thead>
              <tbody>
                {limit.shown.length === 0 && <EmptyRow span={9}><TableEmpty title={`No MTR rows in ${period}`} filtered={!!(q || gone)} onClear={() => { setQ(""); setGone(false); }} /></EmptyRow>}
                {limit.shown.map((r) => (
                  <tr key={r.id} className={r.gone ? "log-voided" : ""}>
                    <td className="tabnum whitespace-nowrap">{r.day ? formatDate(r.day) : <span className="text-warn-fg" title="Not a day the engine counts">{r.dateText || "—"}</span>}</td>
                    <td className="log-code">{r.soi || "—"}</td>
                    <td className="log-code max-sm:hidden">{r.msn || "—"}</td>
                    <td className="log-wrap">{r.product || "—"}{r.gone && <> <Badge tone="warning" title="The MTR sheet no longer has this row: kept, not counted">Gone</Badge></>}</td>
                    <td className="log-code max-sm:hidden">{r.code || "—"}</td>
                    <td className="log-code max-sm:hidden">{r.mtrNo || "—"}</td>
                    <td className="tabnum font-bold">{r.qty === null ? "—" : formatQty(r.qty)}</td>
                    <td className="max-sm:hidden">{r.status || "—"}</td>
                    <td className="log-code max-sm:hidden">{r.mo || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
          <MoreRows limit={limit} noun="MTR rows" />
        </>
      ) : (
        <TableFrame card>
          <table className="erp-table grid-lines w-full border-collapse log-table">
            <caption className="sr-only">The MTR sync&apos;s last runs</caption>
            <thead>
              <tr>
                <th scope="col">When</th><th scope="col">Result</th><th scope="col" className="max-sm:hidden">From</th>
                <th scope="col">Read</th><th scope="col">Added</th><th scope="col">Changed</th><th scope="col" className="max-sm:hidden">Gone</th>
                <th scope="col" className="max-sm:hidden" title="Rows held: a quantity that is not a number">Bad qty</th>
                <th scope="col" className="max-sm:hidden" title="Rows left out: no date the engine can count">No date</th>
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 && <EmptyRow span={9}><TableEmpty title="The sync has not run yet" hint="n8n calls it every hour once MTR_SYNC_TOKEN is set on the server (docs/features/23-mtr-sync.md)." /></EmptyRow>}
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="tabnum whitespace-nowrap">{formatDateTime(r.at)}</td>
                  <td><RunResult r={r} />{r.message && <small className="block text-muted log-wrap">{r.message}</small>}</td>
                  <td className="max-sm:hidden">{r.source === "body" ? "n8n's rows" : "the sheet"}</td>
                  <td className="tabnum">{r.read === null ? "—" : formatFigure(r.read)}</td>
                  <td className="tabnum">{r.added === null ? "—" : formatFigure(r.added)}</td>
                  <td className="tabnum">{r.changed === null ? "—" : formatFigure(r.changed)}</td>
                  <td className="tabnum max-sm:hidden">{r.gone === null ? "—" : formatFigure(r.gone)}</td>
                  <td className="tabnum max-sm:hidden">{r.badQty === null ? "—" : formatFigure(r.badQty)}</td>
                  <td className="tabnum max-sm:hidden">{r.datesSkipped === null ? "—" : formatFigure(r.datesSkipped)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
    </>
  );
}
