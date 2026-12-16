"use client";

import { useMemo, useState } from "react";
import { FilterBar, IconToggle, SearchBox, useSavedFilter, useSavedToggle } from "@/components/FilterControls";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { Kpi, KpiStrip, Segmented } from "@/components/primitives";
import { ColTh, EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { CircleSlash, ExternalLink, GitFork, History, Scale, Truck } from "lucide-react";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import { traceHref } from "@/lib/domain/links";
import { sumOf } from "@/lib/domain/rowPick";
import { formatDate, formatDateTime, formatFigure, formatQty } from "@/lib/domain/format";
import { PERIOD_PRESETS, formatPeriod } from "@/lib/domain/dateSlicer";
import type { SheetCols } from "@/lib/domain/sheet";
import { mtrCounted, mtrRunFrom, type MtrEntry } from "@/lib/tracking/mtrView";
import type { MtrRunView } from "@/lib/server/tracking";
import { mtrStatusSplit as statusSplitOf, mtrStatusWord, type DoneOnlyDiff, type MtrAllocRow, type MtrBalance, type MtrStatusSplit } from "@/lib/tracking/mtrReconcile";

type Recon = { cutoff: string; alloc: MtrAllocRow[]; balance: MtrBalance; status: MtrStatusSplit; doneOnly: DoneOnlyDiff[] } | null;

// The MTR page (Beda 12-12, #456): the MTR rows of a period as the hourly sync stored them (ADR 0008), the gone ones
// marked (kept, counted nowhere), and the sync's last runs. Shows only: the engine counts the rows (Delivered on the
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
export const ALLOC_COLS: SheetCols<MtrAllocRow> = {
  soi: (r) => `${r.soi} · ${r.component}`, counted: (r) => r.counted, byModel: (r) => r.byModel, pool: (r) => r.pool, excess: (r) => r.excess,
  orders: (r) => (r.noOrder ? "No order" : r.dests.map((d) => d.mo).join(" ")), review: (r) => r.review.length,
};
const NO_ALLOC: MtrAllocRow[] = [];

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

export function MtrRowsView({ rows, runs, recon, readAt, from, to, today, month, min, max, days }: {
  rows: MtrEntry[];
  /** The engine's allocation and balance of the supply at its cutoff (brief phase 6); null when not worked out. */
  recon: Recon;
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
  const [view, setView] = useState<"rows" | "alloc" | "recon" | "runs">("rows");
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
    const rs = (which === "total" ? sheet.rows : pick.picked).filter((r) => !r.gone);
    return (
      <>
        <td colSpan={6}>{which === "total" ? "Total" : "Picked"} · {formatFigure(rs.length)} row{rs.length === 1 ? "" : "s"}{which === "total" ? " (gone left out)" : ""}</td>
        <td className="tabnum font-bold">{formatQty(sumOf(rs, (r) => r.qty))}</td>
        <td colSpan={2} className="max-sm:hidden" />
      </>
    );
  };
  const [goneCount, pieces] = useMemo(() => [rows.filter((r) => r.gone).length, mtrCounted(rows)], [rows]);
  const period = formatPeriod(from, to);
  const split = useMemo(() => statusSplitOf(rows), [rows]);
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
        { value: "alloc", label: "Allocation: where the engine put each project's supply", icon: <GitFork size={15} aria-hidden />, word: "Allocation", count: recon?.alloc.length },
        { value: "recon", label: "Reconciliation: the supply at the cutoff in parts that add up", icon: <Scale size={15} aria-hidden />, word: "Reconciliation" },
        { value: "runs", label: "Sync runs: the hourly pulls from the sheet", icon: <History size={15} aria-hidden />, word: "Sync runs", count: runs.length },
      ]} />

      <KpiStrip label={`MTR · ${period}`}>
        <Kpi label="MTR rows" value={formatFigure(rows.length - goneCount)} hint="The sheet's rows in the period, the gone ones left out" />
        <Kpi label="Pieces on the rows" value={formatQty(pieces)} hint="SF01 → PF01: the rows' quantities added up (the figures count them per order on the Dashboard)" />
        {split && <Kpi label="Dispatched (Ready)" value={formatQty(split.ready)} hint="Ready = left our area; counted as delivered by us. Pieces on Ready rows in the period" />}
        {split && <Kpi label="Received (Done)" value={formatQty(split.done)} hint="Done = received at the other end. Pieces on Done rows in the period; Ready not yet Done = awaiting receipt" />}
        <Kpi label="Gone from the sheet" value={formatFigure(goneCount)} hint="Kept in the app, not counted" tone={goneCount ? "text-warn-fg" : ""} />
      </KpiStrip>

      {view === "alloc" ? <AllocView recon={recon} /> : view === "recon" ? <ReconView recon={recon} /> : view === "rows" ? (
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
                  <tr key={r.id} {...rp} className={[rp.className, r.gone && "log-voided"].filter(Boolean).join(" ") || undefined}>
                    <td className="tabnum whitespace-nowrap">{r.day ? formatDate(r.day) : <span className="text-warn-fg" title="Not a day the engine counts">{r.dateText || "—"}</span>}</td>
                    <td className="log-code">{r.soi || "—"}</td>
                    <td className="log-code max-sm:hidden">{r.msn || "—"}</td>
                    <td className="log-wrap">{r.product || "—"}{r.gone && <> <Badge tone="warning" title="The MTR sheet no longer has this row: kept, not counted">Gone</Badge></>}</td>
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

const fig = (n: number) => formatQty(n);

/** Where the engine put each project's component supply (its RULE 3 fill): the orders, by model or the project pool. */
function AllocView({ recon }: { recon: Recon }) {
  const sheet = useSheet(recon?.alloc ?? NO_ALLOC, ALLOC_COLS, "mtr.alloc");
  const limit = useRowLimit(sheet.rows);
  if (!recon) return <TableEmpty framed title="The allocation could not be worked out" hint="No production inputs yet." />;
  return (
    <>
    <TableFrame card sheet={sheet}>
      <table className="erp-table grid-lines w-full border-collapse log-table">
        <caption className="sr-only">Where the MTR supply went, through {formatDate(recon.cutoff)}</caption>
        <thead>
          <tr>
            <ColTh col="soi" name="SOI · component" />
            <ColTh col="counted" name="Supplied" title="MTR pieces counted through the cutoff" />
            <ColTh col="byModel" name="By model" className="max-sm:hidden" title="Lines whose MSN names a BoM of the project" />
            <ColTh col="pool" name="Project pool" className="max-sm:hidden" title="Lines matching no BoM of the project: filled into its MOs in plan order" />
            <ColTh col="orders" name="Orders (supplied / needed)" />
            <ColTh col="excess" name="Excess" title="What no MO of the plan needs" />
            <ColTh col="review" name="Fallback lines" className="max-sm:hidden" title="Lines read by a fallback: one character away from a BoM, or no model match" />
          </tr>
        </thead>
        <tbody>
          {recon.alloc.length === 0 && <EmptyRow span={7}><TableEmpty title="No MTR supply counted yet" /></EmptyRow>}
          {limit.shown.map((r) => (
            <tr key={`${r.soi}|${r.component}`}>
              <td className="log-wrap"><span className="log-code">{r.soi}</span> · {r.component}</td>
              <td className="tabnum font-bold">{fig(r.counted)}</td>
              <td className="tabnum max-sm:hidden">{fig(r.byModel)}</td>
              <td className="tabnum max-sm:hidden">{fig(r.pool)}</td>
              <td className="log-wrap text-xs">{r.noOrder ? <Badge tone="warning" title="No TR order of the plan has this project and component: counted, placed on nothing">No order</Badge>
                : r.dests.map((d) => `${d.mo || "—"} ${fig(d.supplied)} / ${fig(d.need)}`).join(" · ")}</td>
              <td className={`tabnum ${r.excess ? "text-warn-fg font-bold" : ""}`}>{fig(r.excess)}</td>
              <td className="max-sm:hidden text-xs log-wrap">{r.review.length ? r.review.slice(0, 3).map((v) => `${formatDate(v.day)} ${v.mtr || "—"} MSN ${v.msn || "—"} ${v.flag === "typo" ? "≈" : "→"} ${v.bom || "pool"}`).join(" · ") + (r.review.length > 3 ? ` +${r.review.length - 3}` : "") : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
    <MoreRows limit={limit} noun="project components" />
    </>
  );
}

/** The supply at the cutoff in parts that add up, Ready against Done, and the Done-only comparison (information). */
function ReconView({ recon }: { recon: Recon }) {
  if (!recon) return <TableEmpty framed title="The balance could not be worked out" hint="No production inputs yet." />;
  const b = recon.balance, s = recon.status;
  return (
    <div className="space-y-3">
      <KpiStrip label={`MTR balance · through ${formatDate(recon.cutoff)}`}>
        <Kpi label="On the rows" value={fig(b.onRows)} hint="Pieces on the sheet's live rows dated through the cutoff" />
        <Kpi label="Product not mapped" value={fig(b.unmapped)} hint="No Planning library MTR item maps the product to a component: counted nowhere" tone={b.unmapped ? "text-warn-fg" : ""} />
        <Kpi label="Accessories" value={fig(b.accessory)} hint="Items marked Accessory on MTR items: no plan component, counted on nothing" />
        <Kpi label="Counted" value={fig(b.counted)} hint="On the rows less not mapped, accessories and the pairs' other boxes (an HV + an LV cable box = one Cable Box)" />
        <Kpi label="Allocated to orders" value={fig(b.allocated)} />
        <Kpi label="Excess" value={fig(b.excess)} hint="More than the project's MOs need" tone={b.excess ? "text-warn-fg" : ""} />
        <Kpi label="No order" value={fig(b.noOrder)} hint="A project + component no TR order of the plan has" tone={b.noOrder ? "text-warn-fg" : ""} />
        <Kpi label="Unexplained" value={fig(b.unexplained)} hint="Counted − allocated − excess − no order: 0 when the fill holds" tone={b.unexplained ? "text-bad-fg" : ""} />
      </KpiStrip>
      <p className="text-xs text-muted text-center">
        {fig(b.onRows)} on the rows = {fig(b.unmapped)} not mapped + {fig(b.accessory)} accessories + {fig(b.paired)} in pairs + {fig(b.counted)} counted; {fig(b.counted)} counted = {fig(b.allocated)} allocated + {fig(b.excess)} excess + {fig(b.noOrder)} no order + {fig(b.unexplained)} unexplained.
        {b.textQty || b.noDate ? ` Not on the rows at all: ${b.textQty} rows with a quantity that is not a number, ${b.noDate} with a date that is not a day.` : ""}
      </p>
      <KpiStrip label="Ready against Done · every stored row">
        <Kpi label="Dispatched (Ready)" value={fig(s.ready)} hint={`${s.readyRows} rows: left our area, not yet received`} />
        <Kpi label="Received (Done)" value={fig(s.done)} hint={`${s.doneRows} rows: received at the other end`} />
        {s.otherRows > 0 && <Kpi label="Other status" value={fig(s.other)} hint={`${s.otherRows} rows`} />}
        <Kpi label="MOs changed if only Done counted" value={formatFigure(recon.doneOnly.length)} hint="Information only: any MTR line still counts as delivered by us" />
      </KpiStrip>
      {b.unmappedItems.length > 0 && (
        <p className="text-xs text-muted text-center">Not mapped: {b.unmappedItems.slice(0, 8).map((u) => `${u.item} ${fig(u.qty)}`).join(" · ")}{b.unmappedItems.length > 8 ? ` +${b.unmappedItems.length - 8}` : ""}. Map them on Planning library › Factory settings › MTR items.</p>
      )}
      {recon.doneOnly.length > 0 && (
        <TableFrame card enlarge={false}>
          <table className="erp-table grid-lines w-full border-collapse log-table">
            <caption className="bg-surface-2 px-3 py-2 text-left font-bold">If only Done rows counted (information: the count stays any MTR line)</caption>
            <thead><tr><th scope="col">MO</th><th scope="col">Delivered now</th><th scope="col">Done only</th><th scope="col">Difference</th></tr></thead>
            <tbody>
              {recon.doneOnly.slice(0, 50).map((d) => (
                <tr key={d.mo}><td className="log-code">{d.mo}</td><td className="tabnum">{fig(d.delivered)}</td><td className="tabnum">{fig(d.doneOnly)}</td><td className="tabnum text-warn-fg">{d.diff}</td></tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
    </div>
  );
}
