"use client";

import { LINE_NAME } from "@/lib/domain/lines";
import { useMemo, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { GitCompareArrows } from "lucide-react";
import { Button, DataTable, Empty, Facts, Link, Section, SidePanel, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { LINE_HUE, LineSign } from "@/components/pages/PartSign";
import { LateBar, ShareBar } from "@/components/pages/orders/Bars";
import { StandsBar, StationsOf } from "@/components/pages/plans/PlanStations";
import { PlansTabs } from "@/components/pages/plans/PlansTabs";
import { useAddress } from "@/components/pages/useAddress";
import { monthLabelSortKey } from "@/lib/domain/dates";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { ordersHref, plansHref, traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { PLAN_HISTORY_FROM, planDayWords, type PlanMove } from "@/lib/domain/planDays";
import { planStandsAt, type PlanAt } from "@/lib/domain/planStations";
import type { MonthPlan as StoredPlan, WeekPlan } from "@/lib/tracking/planHistory";
import { useSteps, type Steps } from "@/components/pages/useSteps";
import { Strip } from "@/components/pages/strip/Strip";
import { Choice } from "@/components/pages/strip/Choice";

/** A plan with where its units stand (R036). */
type MonthPlan = StoredPlan & { at: PlanAt[] };
const NONE = "–", ALL = "all";
const KIND: Record<PlanMove["kind"], string> = { added: "Added", changed: "Corrected", cancelled: "Cancelled", moved: "Moved here" };
/** A line's own band, as its colour everywhere: green, blue, purple. */
const nameOf = (p: MonthPlan) => p.month || "No month";
const some = (n: number) => (n ? formatFigure(n) : NONE);
const many = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
/** The file in force and the day it came; a plan of the sheet says so. */
function sourceOf(p: MonthPlan): string {
  if (p.later && !p.file && !p.typed && !p.fromSheet) return "Came after this day";
  if (p.file) return `File ${p.file}${p.came ? `, ${formatDayShort(p.came)}` : ""}`;
  return `${p.fromSheet ? "The sheet" : "Typed"}${p.typed ? `${p.fromSheet ? ", then typed" : ""}, ${formatDayShort(p.typed)}` : ""}`;
}

/** Plans, Every plan (ADR 0134, 0141): a row a month plan with what stands in it and what was added, changed and cancelled since it
 *  came; all that happened to one, day by day, opens beside it. Under them the transformers' week plans (`children`). */
export function PlansView({ plans, d, week, children }: { plans: MonthPlan[]; d: PageDay; week: boolean; children: ReactNode }) {
  const [month, setMonth] = useAddress("month"), [open, show] = useAddress("plan"), [rows, setRows] = useAddress("rows");
  const shown = useMemo(() => plans.filter((p) => (month === ALL ? true : month ? p.month === month : p.left > 0)), [plans, month]);
  const months = useMemo(() => [...new Set(plans.map((p) => p.month).filter(Boolean))].sort((a, b) => monthLabelSortKey(b) - monthLabelSortKey(a)), [plans]);
  const picked = plans.find((p) => p.key === open), router = useRouter();
  const { onShown, steps } = useSteps(picked && open, show);
  return (
    <DataPage
      title="Every plan"
      panel={picked && <PlanPanel plan={picked} d={d} steps={steps} byRow={rows === "1"} onByRow={(on) => setRows(on ? "1" : "")} onClose={() => show("")} />}
      strip={<Strip label="Plans" views={<PlansTabs here="all" d={d} week={week} />}
        filters={<Choice label="Plan month" all="Open plans" value={month} onChange={(m) => { setMonth(m); show(""); }} options={[...months.map((m) => ({ value: m, label: m })), { value: ALL, label: "Every plan" }]} />}
        on={month ? 1 : 0} onClear={() => { setMonth(""); show(""); }}
        actions={<Button icon={<GitCompareArrows size={16} aria-hidden />} onClick={() => router.push(dayHref(plansHref("compare"), d))}>Compare with a list</Button>}
        print={{ run: () => window.print() }} excel={{ off: !shown.length, run: () => downloadXlsx(shown.map(sheetRow), `Plans ${d.day}`, "Plans") }} />}
      table={<div className="new-list new-plans">
        <DataTable label="Month plans" noun={{ one: "plan", other: "plans" }} zoom={false} columns={columnsOf(Math.max(1, ...shown.map((p) => p.late)))} rows={shown} rowKey={(p) => p.key} onOpen={(p) => show(p.key)} openKey={open} onShown={onShown}
          groupBy={{ key: (p) => p.line, hue: (l) => LINE_HUE[l], head: (l, rows) => <span className="group-says"><LineSign line={l} size={32} /><b>{LINE_NAME[l as ProductLine]}</b><span>{many(rows.reduce((n, p) => n + p.left, 0), "unit")} left of {formatFigure(rows.reduce((n, p) => n + p.planned, 0))}</span></span> }}
          empty={<Empty title="No open plan" action={<Button onClick={() => setMonth(ALL)}>Show every plan</Button>}>Every order planned is made.</Empty>}
          note={<>Press a plan for its orders at every station and all that happened to it. Made and late as of {formatDayShort(d.day)}.</>} />
        {children}
        <p className="hd-muted">What came, when and from which file is complete from {formatDayShort(PLAN_HISTORY_FROM)} on.</p>
      </div>}
    />
  );
}

const columnsOf = (/** The most late of the plans shown: where the bar is full. */ mostLate: number): Column<MonthPlan>[] => [
  { id: "month", header: "Month plan", value: nameOf, width: 250, pinned: true, filterable: false, cell: (p) => <span className="new-two"><b>{nameOf(p)}</b><span className="hd-muted">{sourceOf(p)}</span></span> },
  { id: "orders", header: "Orders", value: (p) => p.orders, kind: "number", width: 85, filterable: false },
  { id: "planned", header: "Planned", value: (p) => p.planned, kind: "number", width: 95, hidden: true, filterable: false },
  { id: "made", header: "Made", value: (p) => p.made, kind: "number", width: 85, filterable: false },
  { id: "left", header: "Left", value: (p) => p.left, kind: "number", width: 140, filterable: false, cell: (p) => <><b>{formatFigure(p.left)}</b> of {formatFigure(p.planned)}</> },
  { id: "stands", header: "Where it stands", value: (p) => planStandsAt(p.made, p.at), width: 430, filterable: false, cell: (p) => <StandsBar plan={p} /> },
  { id: "late", header: "Late", value: (p) => p.late, kind: "number", width: 80, filterable: false, cell: (p) => (p.late ? <LateBar days={p.late} full={mostLate} /> : NONE) },
  { id: "added", header: "Added since", value: (p) => p.added, kind: "number", width: 115, filterable: false, cell: (p) => some(p.added) },
  { id: "changed", header: "Changed", value: (p) => p.changed, kind: "number", width: 95, filterable: false, cell: (p) => some(p.changed) },
  { id: "cancelled", header: "Cancelled", value: (p) => p.cancelled, kind: "number", width: 115, filterable: false, cell: (p) => some(p.cancelled) },
];
const sheetRow = (p: MonthPlan) => ({ Line: LINE_NAME[p.line], "Month plan": nameOf(p), "Came from": sourceOf(p), Orders: p.orders, Planned: p.planned, Made: p.made, Left: p.left, "Where it stands": planStandsAt(p.made, p.at), Late: p.late, "Added since": p.added, Changed: p.changed, Cancelled: p.cancelled });

/** All that happened to one plan, the newest day first; with `byRow` each order under its day. */
function PlanPanel({ plan: p, d, steps, byRow, onByRow, onClose }: { plan: MonthPlan; d: PageDay; steps: Steps; byRow: boolean; onByRow: (on: boolean) => void; onClose: () => void }) {
  const orders = dayHref(`${ordersHref("order", p.line)}&status=${ALL}&closed=1&month=${encodeURIComponent(p.month || "—")}`, d);
  return (
    <SidePanel panelKey={p.key} steps={steps} title={`${LINE_NAME[p.line]}, ${nameOf(p)}`} sub="Where it stands, then all that happened to it" onClose={onClose}
      actions={<><Link href={orders}>Open its orders</Link>{p.days.length > 0 && <Button aria-pressed={byRow} onClick={() => onByRow(!byRow)}>What changed, row by row</Button>}</>}>
      {p.at.length > 0 && <Section level={3} title="Where it stands" note="A unit stands where its least finished part waits"><StationsOf plan={p} d={d} /></Section>}
      {p.days.map((day) => (
        <Section key={`${day.day}|${day.file}`} level={3} title={formatDayShort(day.day)} note={day.file ? `File ${day.file}` : undefined}>
          <p>{planDayWords(day)}</p>
          {byRow && <Facts items={day.moves.map((m) => ({
            label: KIND[m.kind],
            value: <><Link href={dayHref(traceHref({ mo: m.mo, line: p.line }), d)}>{m.mo}</Link><div>{m.kind === "added" ? many(m.units, "unit") : m.words}</div>{m.reason && <div className="hd-muted">{m.reason}</div>}</>,
          }))} />}
        </Section>
      ))}
      {p.fromSheet > 0 && <Section level={3} title={`Before ${formatDayShort(PLAN_HISTORY_FROM)}`}><p>{many(p.fromSheet, "order")} came from the sheet. No date and no file was kept for them.</p></Section>}
    </SidePanel>
  );
}

/** The transformers' week plans: what came and how much of it was finished by its last day. */
export function WeekPlans({ weeks }: { weeks: WeekPlan[] }) {
  const columns: Column<WeekPlan>[] = [
    { id: "week", header: "Week plan, transformers", value: (w) => w.week, width: 270, pinned: true, filterable: false, cell: (w) => <span className="new-two"><b>Week {w.week}</b><span className="hd-muted">{w.file ?? "The sheet"}</span></span> },
    { id: "came", header: "Came in", value: (w) => w.came, kind: "date", width: 110, filterable: false, cell: (w) => (w.came ? formatDayShort(w.came) : NONE) },
    { id: "lines", header: "Lines in the file", value: (w) => w.lines, kind: "number", width: 140, filterable: false, cell: (w) => (w.lines === null ? NONE : formatFigure(w.lines)) },
    { id: "kept", header: "Kept", value: (w) => (w.asked ? w.finished / w.asked : null), kind: "number", width: 170, filterable: false, cell: (w) => (w.asked ? <ShareBar share={w.finished / w.asked} line="TR" says={w.replacedBy === null ? "so far" : undefined} /> : NONE) },
    { id: "state", header: "State", value: (w) => w.week, width: 380, filterable: false, cell: (w) => <span className="new-two"><span>{w.replacedBy === null ? "In work" : `Replaced by week ${w.replacedBy}`}</span>{w.countedTo && <span className="hd-muted">{formatFigure(w.finished)} of {formatFigure(w.asked)} components finished by {formatDayShort(w.countedTo)}</span>}</span> },
  ];
  return <DataTable label="Week plans, transformers" noun={{ one: "week", other: "weeks" }} zoom={false} columns={columns} rows={weeks} rowKey={(w) => String(w.week)}
    empty={<Empty title="No week plan yet">It shows once a weekly sheet is in.</Empty>} note="Kept = the components finished of those the sheet asked for, with what earlier weeks left." />;
}
