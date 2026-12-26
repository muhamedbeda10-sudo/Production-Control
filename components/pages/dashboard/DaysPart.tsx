"use client";

import { useState } from "react";
import { Button, Chart, DataTable, Empty, Heat, Link, Notice, Section, Segmented, Spark, useMedia, type Column } from "hadi-ui";
import { useRouter } from "next/navigation";
import { useAddress } from "@/components/pages/useAddress";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { hrefWithLine, LINE_NAME } from "@/lib/domain/lines";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { DashboardDays } from "@/lib/server/dashboardPage";
import { dailyTitle, deptStages, deptTitle, lateTitle, machineTitle, type DeptRow, type MachineSum } from "@/lib/tracking/monthDashboard";

const NONE = "–";
/** The machines in sight before the rest are asked for, and the days a phone has room for. */
const MACHINES = 10, PHONE_MACHINES = 4, PHONE_DAYS = 4, TABLET_DAYS = 10;

/** The Records rows of a day, or of a period, narrowed as the figure pressed counts them. */
const rowsHref = (q: Record<string, string>) => `/records?${new URLSearchParams({ view: "rows", ...q })}`;

/** What the days of the period show (#1320): units a day, late orders, departments and machines. */
export function DaysPart({ days: x, d, floor, records }: { days: DashboardDays; d: PageDay; floor: boolean; records: boolean }) {
  if (!x.recorded) return <Empty title="No day of this period is recorded">Pick another period, or a later day.</Empty>;
  return (
    <>
      <div className="dash-two"><Daily x={x} records={records} /><Late x={x} d={d} /></div>
      <Departments x={x} records={records} />
      {records && <Machines x={x} floor={floor} />}
    </>
  );
}

function Daily({ x, records }: { x: DashboardDays; records: boolean }) {
  const router = useRouter(), [asked, setLine] = useAddress("of"), t = x.trend.find((l) => l.line === asked) ?? x.trend[0];
  if (!t) return null;
  const silent = t.points.filter((p) => p.state === "unrecorded").length;
  return (
    <Section title={dailyTitle(t)} note="Units its papers finished each day, any order, against the target" end={x.trend.length > 1 && <Segmented label="Line" value={t.line} onChange={setLine} options={x.trend.map((l) => ({ value: l.line, label: l.line }))} />}>
      <Chart kind="bars" height={230} bare title={`${LINE_NAME[t.line]}: units finished each day`} labels={x.days.map((day) => formatDayShort(day))}
        series={[{ name: "Finished", values: t.points.map((p) => p.made) }, { name: "Target", plan: true, values: t.points.map((p) => p.target) }]}
        onOpen={records ? (_, __, at) => router.push(rowsHref({ day: x.days[at], lineOf: t.line })) : undefined} />
      {silent > 0 && <p className="hd-muted new-foot">{formatFigure(silent)} working day{silent === 1 ? " has" : "s have"} no paper of this line: an empty bar, not a zero.</p>}
    </Section>
  );
}

function Late({ x, d }: { x: DashboardDays; d: PageDay }) {
  const router = useRouter();
  return (
    <Section title={lateTitle(x.late, x.days)} note="Late orders at the end of each day with papers">
      {!x.late.length ? <Empty title="No order was late in these days" /> : (
        <Chart kind="line" height={230} bare title="Late orders at the end of each day" labels={x.days.map((day) => formatDayShort(day))} series={x.late.map((l) => ({ name: LINE_NAME[l.line], values: l.values }))}
          onOpen={(_, name, at) => { const l = x.late.find((s) => LINE_NAME[s.line] === name)?.line; if (l) router.push(dayHref(`${hrefWithLine("/orders", l)}&view=order&only=late&day=${x.days[at]}`, d)); }} />
      )}
    </Section>
  );
}

/** The rows behind a department's cell, as Records keeps them. */
const behind = (r: DeptRow) => ({ stage: deptStages(r.line, r.dept).join(","), ...(r.dept === "Pressing" ? { q: "press" } : {}) });
const cellHref = (r: DeptRow, day: string) => (r.dept === "Delivery" ? `/handover?step=mtr&from=${day}&to=${day}` : rowsHref({ day, lineOf: r.line, ...behind(r) }));

function Departments({ x, records }: { x: DashboardDays; records: boolean }) {
  const router = useRouter(), phone = useMedia("(max-width: 900px)"), narrow = useMedia("(max-width: 1200px)"), few = phone ? PHONE_DAYS : TABLET_DAYS, [back, setBack] = useState(0);
  // a phone or a tablet has room for a few days: those with a figure, the last ones first
  const read = x.days.map((_, i) => i).filter((i) => x.depts.some((r) => r.values[i] !== null)), last = Math.max(0, read.length - back * few), silent = x.depts.reduce((n, r) => n + r.silent, 0);
  const shown = narrow ? read.slice(Math.max(0, last - few), last) : x.days.map((_, i) => i);
  return (
    <Section title={deptTitle(x.depts)} note="Each department's share of its target a day, in percent. A day counts whole components, none over its own target"
      end={narrow && read.length > few && <span className="new-answers"><Button disabled={last <= few} onClick={() => setBack(back + 1)}>Earlier days</Button><Button disabled={!back} onClick={() => setBack(back - 1)}>Later days</Button></span>}>
      {!x.depts.length ? <Empty title="No department has a paper in these days" /> : (
        <div className="dash-heat">
          <Heat title="Percent of the target" unit="%" tone="success" rows={x.depts.map((r) => (phone ? r.short : r.label))} columns={shown.map((i) => (phone ? formatDayShort(x.days[i]) : String(Number(x.days[i].slice(8)))))} values={x.depts.map((r) => shown.map((i) => r.values[i]))}
            onOpen={records ? (row, column) => { if (x.depts[row].values[shown[column]] !== null) router.push(cellHref(x.depts[row], x.days[shown[column]])); } : undefined} />
          {silent > 0 && <p className="hd-muted new-foot">A dash is a day off, or a day nothing came in of the department ({formatFigure(silent)} on working days): no paper, or for delivery no MTR row. A 0 is a day it made no whole component.</p>}
        </div>
      )}
    </Section>
  );
}

function Machines({ x, floor }: { x: DashboardDays; floor: boolean }) {
  const phone = useMedia("(max-width: 900px)"), [all, setAll] = useState(false), stops = floor && !x.stopsUnread;
  const few = phone ? PHONE_MACHINES : MACHINES, rows = all ? x.machines : x.machines.slice(0, few), more = x.machines.length - few;
  const plain = { sortable: false, filterable: false } as const, of = { from: x.from, to: x.to };
  // one day is a day to Records, more is a period
  const inRows = (m: MachineSum) => rowsHref(x.from === x.to ? { day: x.to, q: m.machine } : { ...of, q: m.machine });
  const columns: Column<MachineSum>[] = [
    { id: "machine", header: "Machine", value: (m) => m.machine, width: 190, ...plain, cell: (m) => <span className="new-two"><Link href={inRows(m)}>{m.machine}</Link><span className="hd-muted">{m.centre}</span></span> },
    { id: "worked", header: "Days worked", value: (m) => m.worked, kind: "number", width: 120, ...plain, cell: (m) => `${formatFigure(m.worked)} of ${formatFigure(x.recorded)}` },
    ...(stops ? [{ id: "stood", header: "Hours stood", value: (m) => m.stood, kind: "number", width: 120, ...plain, cell: (m) => (m.stood ? <Link href={`/records?${new URLSearchParams({ view: "stops", ...of, q: m.machine })}`}>{formatFigure(m.stood)} h</Link> : NONE) }] satisfies Column<MachineSum>[] : []),
    { id: "pieces", header: "Pieces, day by day", value: () => "", width: 230, ...plain, cell: (m) => <Spark label={`${m.machine}: pieces a day`} values={m.pieces} /> },
    { id: "usual", header: "Its usual day", value: (m) => m.usual, kind: "number", width: 125, ...plain, cell: (m) => (m.usual === null ? <span className="hd-muted">Too few days</span> : formatFigure(Math.round(m.usual))) },
  ];
  return (
    <Section title={machineTitle(x.machines, stops)} note={`The days each machine worked of the ${formatFigure(x.recorded)} with papers, and its pieces as the papers write them${stops ? ". Hours stood leave planned maintenance out" : ""}`}>
      {floor && x.stopsUnread && <Notice tone="warning">The machine stops could not be read just now. Refresh the page to try again.</Notice>}
      <DataTable label="Machines" zoom={false} phone="cards" noun={{ one: "machine", other: "machines" }} rows={rows} rowKey={(m) => m.machine} columns={columns} empty={<Empty title="No paper names a machine in these days" />} />
      {more > 0 && <Button variant="quiet" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show the first ones only" : `Show ${formatFigure(more)} more machine${more === 1 ? "" : "s"}`}</Button>}
    </Section>
  );
}

