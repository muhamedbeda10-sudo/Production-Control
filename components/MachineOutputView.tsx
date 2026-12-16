"use client";

import { Fragment, useMemo } from "react";
import Link from "next/link";
import { FilterBar, FilterSelect, SearchBox, useSavedFilter } from "@/components/FilterControls";
import { LinePicker } from "@/components/LinePicker";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { Kpi, KpiStrip } from "@/components/primitives";
import { exportCol } from "@/lib/domain/exportCol";
import { TableEmpty, TableFrame, EmptyRow } from "@/components/DataTable";
import { Badge } from "@/components/Badge";
import { formatFigure, formatQty } from "@/lib/domain/format";
import { PERIOD_PRESETS, formatPeriod } from "@/lib/domain/dateSlicer";
import { SHOP_LABEL, lineParam } from "@/lib/domain/lines";
import { machineOutput, machineOutputChoices } from "@/lib/tracking/machineOutput";
import type { LogEntry } from "@/lib/tracking/recordingLog";

// Machine output (Beda 12-12, #454): per machine over a period, the pieces of each part it made (stage, component,
// Parts #), how many rows and days, and pieces a day. The sums are lib/tracking/machineOutput.ts; this shows them.
// The period is the app's one date filter (quick picks + the timeline); a machine opens its day on the Log.

/** A part's FG codes, the first two and how many more (all of them in the cell's title). */
const fgsText = (fgs: readonly string[]) => (fgs.length <= 2 ? fgs.join(", ") || "—" : `${fgs.slice(0, 2).join(", ")} +${fgs.length - 2}`);

/** A day's Log, on the machine's line (where the Day summary lists it by machine). */
const logDayHref = (day: string) => `/log?day=${day}`;

export function MachineOutputView({ entries, from, to, today, week, min, max, days }: {
  entries: LogEntry[];
  from: string;
  to: string;
  today: string;
  week: { label: string; from: string; to: string };
  min: string;
  max: string;
  days: string[];
}) {
  const [lineRaw, setLine] = useSavedFilter("machines.line");
  const line = lineParam(lineRaw) ?? "";
  const [machine, setMachine] = useSavedFilter("machines.machine");
  const [stage, setStage] = useSavedFilter("machines.stage");
  const [q, setQ] = useSavedFilter("machines.q");

  const choices = useMemo(() => machineOutputChoices(entries, line), [entries, line]);
  const { machines, pieces, parts: partRows, days: daysIn } = useMemo(() => machineOutput(entries, { from, to, line, machine, stage, q }), [entries, from, to, line, machine, stage, q]);
  const hasActive = !!(line || machine || stage || q);
  const reset = () => { setLine(""); setMachine(""); setStage(""); setQ(""); };
  const period = formatPeriod(from, to);

  return (
    <>
      <FilterBar count={partRows} total={partRows} showCount={false} onReset={reset} hasActive={hasActive}
        head={<>
          <UrlDateSlicer inline encoding="fromTo" from={from} to={to} min={min} max={max} today={today} presets={PERIOD_PRESETS} defaultRange={week} marks={days} />
          <SearchBox value={q} onChange={setQ} placeholder="Search machine, part, Parts #, FG…" settle />
        </>}
      >
        <LinePicker mode="filter" label="Line" value={line} word={false} onChange={(l) => { setLine(l); setMachine(""); setStage(""); }} />
        <FilterSelect multi label="Machine" value={machine} onChange={setMachine} allLabel="Every machine" options={choices.machines.map((m) => ({ value: m, label: m }))} />
        <FilterSelect multi label="Stage" value={stage} onChange={setStage} options={choices.stages.map((s) => ({ value: s, label: s }))} />
      </FilterBar>

      <KpiStrip label={`Machine output · ${period}`}>
        <Kpi label="Machines" value={formatFigure(machines.length)} />
        <Kpi label="Pieces" value={formatQty(pieces)} hint="Quantity × distinct part numbers" />
        <Kpi label="Days with rows" value={formatFigure(daysIn)} />
        <Kpi label="Pieces a day" value={daysIn ? formatQty(Math.round(pieces / daysIn)) : "—"} hint="Pieces over the days that hold a row" />
      </KpiStrip>

      <TableFrame card>
        <table className="erp-table grid-lines w-full border-collapse log-table">
          <caption className="sr-only">What each machine made, part by part, {period}</caption>
          <thead>
            <tr>
              <th scope="col">Machine · stage</th>
              <th scope="col">Part</th>
              <th scope="col" title="One row per distinct part number">Parts #</th>
              <th scope="col" className="max-sm:hidden">FG</th>
              <th scope="col" {...exportCol("pieces")}>Pieces</th>
              <th scope="col" className="max-sm:hidden" title="Production rows (papers' lines)">Rows</th>
              <th scope="col" className="max-sm:hidden" {...exportCol("days")}>Days</th>
              <th scope="col" title="Pieces over the days it was made" {...exportCol("aDay", { op: "div", of: ["pieces", "days"], round: 0 })}>A day</th>
            </tr>
          </thead>
          <tbody>
            {machines.length === 0 && <EmptyRow span={8}><TableEmpty title={`Nothing recorded in ${period}`} filtered={hasActive} onClear={reset} /></EmptyRow>}
            {machines.map((m) => {
              const made = m.pieces;
              return (
                <Fragment key={`${m.shop}|${m.machine}`}>
                  <tr className="font-semibold bg-surface-2/60">
                    <th scope="rowgroup" colSpan={4} className="text-start">
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {m.machine}
                        <Badge>{SHOP_LABEL[m.shop]}</Badge>
                        <span className="text-xs text-muted font-normal">{m.stages.join(" · ")} · {formatFigure(m.shifts)} shift{m.shifts === 1 ? "" : "s"}</span>
                      </span>
                    </th>
                    <td className="tabnum">{formatQty(made)}</td>
                    <td className="tabnum max-sm:hidden">{formatFigure(m.rows)}</td>
                    <td className="tabnum max-sm:hidden">{formatFigure(m.days)}</td>
                    <td className="tabnum">{m.days ? formatQty(Math.round(made / m.days)) : "—"}</td>
                  </tr>
                  {m.parts.map((p) => (
                    <tr key={`${p.stage}|${p.part}|${p.partsNo}|${p.extra ?? ""}`}>
                      <td className="text-muted">{p.stage || "—"}</td>
                      <td className="log-wrap">{p.part || "—"}{p.extra && <small className="block text-muted" title="Extra work: on no plan, in no plan figure">Extra · {p.extra}</small>}</td>
                      <td className="tabnum log-wrap">{p.partsNo || "—"}</td>
                      <td className="log-code max-sm:hidden" title={p.fgs.join(", ")}>{fgsText(p.fgs)}</td>
                      <td className="tabnum font-bold">{formatQty(p.pieces)}</td>
                      <td className="tabnum max-sm:hidden">{formatFigure(p.rows)}</td>
                      <td className="tabnum max-sm:hidden">{formatFigure(p.days)}</td>
                      <td className="tabnum">{p.days ? formatQty(Math.round(p.pieces / p.days)) : "—"}</td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </TableFrame>
      <p className="text-xs text-muted text-center">
        Each part number receives the paper quantity. For example, 10 × parts 1–6 counts as 60 pieces on one row. Voided rows are excluded. Extra work (lines on no plan) is listed as its own part, marked Extra. A day&apos;s rows, machine by machine, are on the <Link href={logDayHref(to)} className="text-brand-ink hover:underline">Log&apos;s Day summary</Link>.
      </p>
    </>
  );
}
