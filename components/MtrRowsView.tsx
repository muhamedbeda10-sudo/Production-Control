"use client";

import { useMemo, useState } from "react";
import { FilterBar, IconToggle, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { Segmented } from "@/components/primitives";
import { ColTh, EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { CircleSlash, ExternalLink, History, Truck } from "lucide-react";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import { traceHref } from "@/lib/domain/links";
import { sumOf } from "@/lib/domain/rowPick";
import { formatDate, formatDateTime, formatFigure, formatQty } from "@/lib/domain/format";
import { PERIOD_PRESETS, formatPeriod } from "@/lib/domain/dateSlicer";
import { mtrStatusWord } from "@/lib/tracking/mtrReconcile";
import type { SheetCols } from "@/lib/domain/sheet";
import { mtrLive, mtrRunFrom, type MtrEntry } from "@/lib/tracking/mtrView";
import type { MtrRunView } from "@/lib/server/tracking";

// The MTR page (Beda 12-12, #456): the MTR rows of a period as the hourly sync stored them (ADR 0008), the gone ones
// marked (kept, counted nowhere), and the sync's last runs; rows only (Beda 16-12, #977: the allocation and the
// reconciliation are summaries, read in the reports, source mtrAlloc). Shows only: the engine counts the rows (Delivered on the
// Plan Tracker, Supplied to Area 2 on the Dashboard, the report's MTR tab).

export const COLS: SheetCols<MtrEntry> = {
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
/** The runs' and the allocation's heads sort and filter (Beda 15-12: every table filters from its column heads). */
export const RUN_COLS: SheetCols<MtrRunView> = {
  at: (r) => r.at, result: (r) => r.result, from: (r) => mtrRunFrom(r), read: (r) => r.read, added: (r) => r.added, changed: (r) => r.changed,
  gone: (r) => r.gone, badQty: (r) => r.badQty, noDate: (r) => r.datesSkipped,
};

function RunResult({ r }: { r: MtrRunView }) {
  const tone = r.result === "ok" ? "success" : r.result === "unchanged" ? "neutral" : "danger";
  const word = r.result === "ok" ? "Taken" : r.result === "unchanged" ? "No change" : r.result.startsWith("rejected:") ? `Refused: ${r.result.slice(9)}` : "Failed";
  return <Badge tone={tone} title={r.message ?? undefined}>{word}</Badge>;
}

/** The sync's state in one line beside the title (#863): when the sheet was read and how the last run went;
 *  never a big "Never" figure among the counts. */
function SyncState({ last, readAt }: { last: MtrRunView | undefined; readAt: string | null }) {
  if (!last && !readAt) return <Badge tone="warning" title="No sync of the MTR sheet has run yet">Not synced yet</Badge>;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted whitespace-nowrap" title={readAt ? `Rows read from the sheet ${formatDateTime(readAt)}` : "No sync taken yet"}>
      Synced {last ? formatDateTime(last.at) : "—"}{last && <RunResult r={last} />}
    </span>
  );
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
  const sheet = useSheet(shown, COLS, "mtr.rows");
  const limit = useRowLimit(sheet.rows);
  // the rows picked as on Log › Recorded (#952): read only, the menu opens the row's MO, the foot sums the pieces
  const pick = useRowPick(sheet.rows, {
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null;
      const entries: MenuEntry[] = [{ heading: one ? `${one.soi || one.mtrNo || "MTR row"} · ${one.product || "—"}` : `${rs.length} MTR rows picked` }];
      if (one?.mo) entries.push({ key: "mo", label: `Open ${one.mo} on Trace`, icon: ExternalLink, onSelect: () => { window.location.href = traceHref({ mo: one.mo }); } });
      return entries;
    },
  });
  const mtrFoot = (which: "total" | "picked") => {
    const rs = (which === "total" ? sheet.rows : pick.picked).filter(mtrLive);
    return (
      <>
        <td colSpan={6}>{which === "total" ? "Total" : "Picked"} · {formatFigure(rs.length)} row{rs.length === 1 ? "" : "s"}{which === "total" ? " (gone and voided left out)" : ""}</td>
        <td className="tabnum font-bold">{formatQty(sumOf(rs, (r) => r.qty))}</td>
        <td colSpan={2} className="max-sm:hidden" />
      </>
    );
  };
  const goneCount = useMemo(() => rows.filter((r) => r.gone).length, [rows]);
  const period = formatPeriod(from, to);
  const last = runs[0];
  const runSheet = useSheet(runs, RUN_COLS, "mtr.runs");

  return (
    <>
      <FilterBar count={sheet.rows.length} total={rows.length} onReset={() => { setQ(""); setGone(false); }} hasActive={!!(q || gone)}
        actions={<SyncState last={last} readAt={readAt} />}
        head={<>
          <UrlDateSlicer inline encoding="fromTo" from={from} to={to} min={min} max={max} today={today} presets={PERIOD_PRESETS} defaultRange={month} marks={days} />
          <SearchBox value={q} onChange={setQ} placeholder="Search SOI, MSN, product, MTR#, MO…" settle />
        </>}
      >
        <IconToggle label="Gone from the sheet only (kept, not counted)" icon={CircleSlash} pressed={gone} onClick={() => setGone(!gone)} count={goneCount} />
      </FilterBar>
      <Segmented tabs label="Show" value={view} onChange={setView} options={[
        { value: "rows", label: "MTR rows", icon: <Truck size={15} aria-hidden />, word: "Rows", count: rows.length },
        { value: "runs", label: "Sync runs: the hourly pulls from the sheet", icon: <History size={15} aria-hidden />, word: "Sync runs", count: runs.length },
      ]} />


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
                {limit.shown.map((r) => { const rp = pick.rowProps(r); return (
                  <tr key={r.id} {...rp} className={[rp.className, !mtrLive(r) && "log-voided"].filter(Boolean).join(" ") || undefined}>
                    <td className="tabnum whitespace-nowrap">{r.day ? formatDate(r.day) : <span className="text-warn-fg" title="Not a day the engine counts">{r.dateText || "—"}</span>}</td>
                    <td className="log-code">{r.soi || "—"}</td>
                    <td className="log-code max-sm:hidden">{r.msn || "—"}</td>
                    <td className="log-wrap">{r.product || "—"}{r.gone && <> <Badge tone="warning" title="The MTR sheet no longer has this row: kept, not counted">Gone</Badge></>}{r.voided && <> <Badge tone="neutral" title={`Voided: ${r.voided} (kept, not counted)`}>Voided</Badge></>}</td>
                    <td className="log-code max-sm:hidden">{r.code || "—"}</td>
                    <td className="log-code max-sm:hidden">{r.mtrNo || "—"}</td>
                    <td className="tabnum font-bold">{r.qty === null ? "—" : formatQty(r.qty)}</td>
                    <td className="max-sm:hidden">{r.status ? mtrStatusWord(r.status) : "—"}</td>
                    <td className="log-code max-sm:hidden">{r.mo ? <a href={traceHref({ mo: r.mo })} title="Open it on Trace">{r.mo}</a> : "—"}</td>
                  </tr>
                ); })}
              </tbody>
              <PickFoot shown={limit.shown.length} picked={pick.picked.length}>{mtrFoot}</PickFoot>
            </table>
          </TableFrame>
          {pick.menu}
          <MoreRows limit={limit} noun="MTR rows" />
        </>
      ) : (
        <TableFrame card sheet={runSheet}>
          <table className="erp-table grid-lines w-full border-collapse log-table">
            <caption className="sr-only">The MTR sync&apos;s last runs</caption>
            <thead>
              <tr>
                <ColTh col="at" name="When" /><ColTh col="result" name="Result" /><ColTh col="from" name="From" className="max-sm:hidden" />
                <ColTh col="read" name="Read" /><ColTh col="added" name="Added" /><ColTh col="changed" name="Changed" /><ColTh col="gone" name="Gone" className="max-sm:hidden" />
                <ColTh col="badQty" name="Bad qty" className="max-sm:hidden" title="Rows held: a quantity that is not a number" />
                <ColTh col="noDate" name="No date" className="max-sm:hidden" title="Rows left out: no date the engine can count" />
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 && <EmptyRow span={9}><TableEmpty title="The sync has not run yet" hint="n8n calls it every hour once MTR_SYNC_TOKEN is set on the server (docs/features/23-mtr-sync.md)." /></EmptyRow>}
              {runSheet.rows.map((r) => (
                <tr key={r.id}>
                  <td className="tabnum whitespace-nowrap">{formatDateTime(r.at)}</td>
                  <td><RunResult r={r} />{r.message && <small className="block text-muted log-wrap">{r.message}</small>}</td>
                  <td className="max-sm:hidden">{mtrRunFrom(r)}</td>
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

