"use client";

import { DataTable, Empty, Link, Progress, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { OrderName } from "@/components/pages/OrderName";
import { PlansTabs } from "@/components/pages/plans/PlansTabs";
import { Strip } from "@/components/pages/strip/Strip";
import { usePrinting } from "@/components/pages/usePrinting";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { plansHref, traceHref } from "@/lib/domain/links";
import type { DayOutcome, JobOutcome } from "@/lib/domain/machinePlan";
import { amountWords, doWord, WENT_WORD, wentOf } from "@/lib/domain/machineWords";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

const TONE = { met: "success", waits: "info", short: "warning", none: "danger" } as const;
type Row = JobOutcome & { key: string };

/** Plans, Machines, an approved day beside its papers (R047): what each job was given and what was made of it. */
export function MachineDay({ went, lines, d }: { went: DayOutcome; lines: readonly ProductLine[]; d: PageDay }) {
  const { printing, print } = usePrinting(), rows = went.jobs.flatMap((j, i): Row[] => (lines.includes(j.line) ? [{ ...j, key: `${j.resource}|${j.work}|${i}` }] : [])), met = rows.filter((j) => wentOf(j) === "met").length, day = formatDayShort(went.day);
  const says = went.read ? `${day}: ${formatFigure(met)} of ${formatFigure(rows.length)} jobs done as planned` : `${day}: its papers are not in yet`;
  const columns: Column<Row>[] = [
    { id: "bom", header: "BoM", value: (j) => j.bom || j.mo, width: 200, pinned: true, cell: (j) => <OrderName bom={j.bom} mo={j.mo} href={dayHref(traceHref({ mo: j.mo, line: j.line }), d)} /> },
    { id: "work", header: "Work", value: (j) => `${doWord(j)} ${componentName(j.component)}`, width: 220, cell: (j) => <span className="new-two"><span>{doWord(j)} {componentName(j.component)}</span>{j.partNames && <span className="hd-muted machine-parts" title={j.partNames}>{j.partNames}</span>}</span> },
    { id: "given", header: "Planned", value: (j) => j.amount, kind: "number", width: 110, filterable: false, cell: (j) => amountWords(j.amount, j.unit) },
    { id: "made", header: "Made", value: (j) => (went.read ? j.made : null), kind: "number", width: 190, filterable: false, cell: (j) => (went.read ? <Progress value={Math.min(j.made, j.amount)} of={j.amount} label={`Made of ${j.bom}`} tone={TONE[wentOf(j)]} words={`${formatFigure(j.made)} of ${formatFigure(j.amount)}`} /> : "–") },
    { id: "state", header: "How it went", value: (j) => (went.read ? WENT_WORD[wentOf(j)] : null), width: 130, cell: (j) => (went.read ? <Status tone={TONE[wentOf(j)]}>{WENT_WORD[wentOf(j)]}</Status> : "–") },
  ];
  const excel = () => downloadXlsx(rows.map((j) => ({ Machine: j.resource, BoM: j.bom, Order: j.mo, Work: `${doWord(j)} ${componentName(j.component)}`, Planned: j.amount, Made: went.read ? j.made : "", Unit: j.unit === "pcs" ? "pieces" : "units", "How it went": went.read ? WENT_WORD[wentOf(j)] : "" })), `Machine day ${went.day}`, "Machine day");
  return (
    <DataPage title={says} strip={<>
      <Strip label="Plans" views={<PlansTabs here="machines" d={d} week={lines.includes("TR")} />} print={{ run: print, off: !rows.length }} excel={{ run: excel, off: !rows.length }} />
      <div className="plan-head"><h2>{says}</h2><span className="hd-muted"><span><Link href={dayHref(plansHref("machines"), d)}>Back to the plan</Link></span></span></div>
    </>}
      table={<div className="new-list machine-plan">
        <DataTable fill={!printing} full label={says} name="machine-day" phone="cards" noun={{ one: "job", other: "jobs" }} columns={columns} rows={rows} rowKey={(j) => j.key} groupBy={{ key: (j) => j.resource }}
          empty={<Empty title="No job of this day is on your lines" />}
          note={<>{went.approvedBy ? `Approved by ${went.approvedBy}. ` : ""}{went.read && went.beside.length > 0 && <>Made beside the plan: {went.beside.slice(0, 6).map((b) => `${b.resource}, ${b.what}, ${amountWords(b.amount, b.unit)}`).join("; ")}{went.beside.length > 6 && `; and ${formatFigure(went.beside.length - 6)} more`}.</>}</>} />
      </div>} />
  );
}
