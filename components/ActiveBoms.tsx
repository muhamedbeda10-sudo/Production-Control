"use client";

import { useMemo } from "react";
import Link from "next/link";
import { FilterBar, FilterSelect, useSavedFilter } from "@/components/FilterControls";
import { LinePicker } from "@/components/LinePicker";
import { TraceSearch } from "@/components/TraceSearch";
import { Boxes, CalendarClock, CircleAlert, Unlink, CalendarCheck } from "lucide-react";
import { EmptyRow, MoreRows, SheetButton, TableEmpty, TableFrame, useRowLimit, useSheet } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { PartsStateBadge } from "@/components/PartsStateBadge";
import { Meter } from "@/components/Meter";
import { formatDate, formatFigure, formatQty } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { LINE_WORD, hasWeeklyPlan, type ProductLine } from "@/lib/domain/lines";
import type { SheetCols } from "@/lib/domain/sheet";
import type { ActiveBom } from "@/lib/tracking/bomMap";

// Trace's landing (#536, ADR 0065): every BoM active on the line now — an open MO on its plans, or on the weekly sheet in
// force — Delayed first, then those with parts holding the next unit back; each opens its map. Every figure is the
// server's (lib/tracking/bomMap.ts `activeBoms`); this filters and shows.

const STATES = [
  { value: "delayed", label: "Delayed" }, { value: "missing", label: "Missing parts" }, { value: "started", label: "In progress" },
  { value: "idle", label: "Not started" }, { value: "done", label: "Complete" }, { value: "nomap", label: "No map · open" }, { value: "weekonly", label: "Weekly only" },
];
export const COLS: SheetCols<ActiveBom> = {
  bom: (b) => b.bom, mos: (b) => b.openMos, done: (b) => b.complete, qty: (b) => b.qty, at: (b) => b.at || null,
  missing: (b) => b.missing, delayed: (b) => b.delayed, due: { get: (b) => b.due, text: (v) => (typeof v === "string" ? formatDate(v) : "") },
};

export function ActiveBoms({ line, boms, month, countedTo }: { line: ProductLine; boms: ActiveBom[]; month: string; countedTo: string | null }) {
  const [q, setQ] = useSavedFilter("trace.q");
  const [state, setState] = useSavedFilter("trace.state");
  const [plan, setPlan] = useSavedFilter("trace.plan");
  const needle = q.trim().toLowerCase();
  const scope = useMemo(() => boms.filter((b) => (!needle || b.bom.toLowerCase().includes(needle))
    && (!plan || (plan === "week" ? b.inWeek : b.inMonth))), [boms, needle, plan]);
  const shown = useMemo(() => scope.filter((b) => !state || (state === "delayed" ? b.delayed > 0
    : state === "missing" ? b.missing > 0 : state === "weekonly" ? !b.openMos : state === "nomap" ? b.openMos > 0 && !b.hasMap : b.state === state)), [scope, state]);
  const sheet = useSheet(shown, COLS, "trace.boms");
  const limit = useRowLimit(sheet.rows);
  const totals = useMemo(() => ({ delayed: scope.filter((b) => b.delayed).length, missing: scope.filter((b) => b.missing).length, noMap: scope.filter((b) => b.openMos > 0 && !b.hasMap).length }), [scope]);
  const reset = () => { sheet.clear(); setQ(""); setState(""); setPlan(""); };
  const active = sheet.filtered || !!(q || state || plan);

  return (
    <div className="trace-index flex flex-col gap-3">
      <FilterBar count={sheet.rows.length} total={boms.length} onReset={reset} hasActive={active}
        head={<>
          <LinePicker mode="route" />
          <TraceSearch line={line} filter={{ value: q, set: setQ }} />
        </>}
      >
        <FilterSelect label="State" value={state} onChange={setState} options={STATES} />
        <FilterSelect label="Plan" value={plan} onChange={setPlan} options={[{ value: "month", label: month }, ...(hasWeeklyPlan(line) ? [{ value: "week", label: "Weekly sheet in force" }] : [])]} />
      </FilterBar>

      <div className="trace-stats" role="group" aria-label={`Active BoMs of the ${LINE_WORD[line]}`}>
        {[
          { id: "", label: "Active BOMs", count: scope.length, icon: Boxes, hue: "brand" },
          { id: "delayed", label: "Delayed", count: totals.delayed, icon: CalendarClock, hue: "bad" },
          { id: "missing", label: "Missing parts", count: totals.missing, icon: CircleAlert, hue: "warn" },
          { id: "nomap", label: "No map · open", count: totals.noMap, icon: Unlink, hue: "info" },
        ].map(({ id, label, count, icon: Icon, hue }) => (
          <button key={id} type="button" className="trace-stat" data-hue={hue} aria-pressed={state === id}
            onClick={() => setState(state === id ? "" : id)}>
            <span className="trace-stat-icon"><Icon size={18} aria-hidden /></span>
            <span>{label}</span>
            <strong>{formatFigure(count)}</strong>
          </button>
        ))}
        <div className="trace-date"><CalendarCheck size={16} aria-hidden /> Papers to <strong>{countedTo ? formatDate(countedTo) : "—"}</strong></div>
      </div>

      <TableFrame card sheet={sheet} density="own">
        <table className="erp-table w-full border-collapse log-table trace-table">
          <caption className="sr-only">Active BoMs of the {LINE_WORD[line]}</caption>
          <thead>
            <tr>
              <th scope="col">BoM<SheetButton col="bom" name="BoM" /></th>
              <th scope="col" className="max-sm:hidden">MOs<SheetButton col="mos" name="MOs" /></th>
              <th scope="col">Complete<SheetButton col="done" name="Complete" /></th>
              <th scope="col" className="max-sm:hidden" title="The earliest stage with work left">Now at<SheetButton col="at" name="Now at" /></th>
              <th scope="col" className="max-sm:hidden" title="Parts that hold the next whole unit back">Missing<SheetButton col="missing" name="Missing" /></th>
              <th scope="col" className="max-sm:hidden">Delayed<SheetButton col="delayed" name="Delayed" /></th>
              <th scope="col" className="max-sm:hidden">Due<SheetButton col="due" name="Due" /></th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {limit.shown.length === 0 && <EmptyRow span={8}><TableEmpty title={`No active BoM of the ${LINE_WORD[line]}`} filtered={active} onClear={reset} /></EmptyRow>}
            {limit.shown.map((b) => (
              <tr key={b.bom}>
                <td className="log-code trace-code">
                  <Link className="text-brand-ink font-bold hover:underline ltr" href={traceHref({ bom: b.bom, line })} title={`The map of ${b.bom}`}>{b.bom}</Link>
                  <span className="ms-1 inline-flex gap-1">
                    {b.inWeek && <Badge tone="info" title="On the weekly sheet in force">Week</Badge>}
                    {!b.hasMap && <Badge tone="warning" title="No parts map: its Parts # papers make no units">No map</Badge>}
                  </span>
                </td>
                <td className="tabnum max-sm:hidden">{b.openMos}{b.mos > b.openMos && <span className="text-muted"> / {b.mos}</span>}</td>
                <td className="tabnum"><div className="trace-done"><span><span className="font-semibold">{formatQty(b.complete)}</span><span className="text-muted"> / {formatQty(b.qty)}</span></span><Meter size="sm" value={b.qty ? b.complete / b.qty : 0} label={`${b.bom} complete`} /></div></td>
                <td className="max-sm:hidden">{b.at || "—"}</td>
                <td className={`max-sm:hidden tabnum ${b.missing ? "text-bad-fg font-semibold" : "text-muted"}`}>{formatQty(b.missing)}</td>
                <td className={`tabnum max-sm:hidden ${b.delayed ? "text-bad-fg font-semibold" : "text-muted"}`}>{formatQty(b.delayed)}</td>
                <td className="tabnum whitespace-nowrap max-sm:hidden">{b.due ? formatDate(b.due) : "—"}</td>
                <td>{b.delayed ? <Badge tone="danger">Delayed</Badge> : <PartsStateBadge state={b.state} />}
                  {b.missing > 0 && <small className="block sm:hidden text-bad-fg">{formatQty(b.missing)} missing</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      <MoreRows limit={limit} noun="BoMs" />
    </div>
  );
}
