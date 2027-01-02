"use client";

import type { ReactNode } from "react";
import { Link } from "hadi-ui";
import { LineSign } from "@/components/pages/PartSign";
import { Page } from "@/components/pages/Page";
import { useViewHref } from "@/components/pages/records/RecordsViews";
import { Strip } from "@/components/pages/strip/Strip";
import { DayBars, TileShare } from "@/components/pages/Tile";
import { formatFigure } from "@/lib/domain/format";
import { LINE_NAME } from "@/lib/domain/lines";
import { ordersHref, planHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { ToComplete } from "@/lib/server/factoryDay";
import type { DayThings } from "@/lib/server/threeThings";
import { factoryTitle, lastSays, lateSays, planSays, type FactoryLine } from "@/lib/tracking/factoryDay";
import type { Thing } from "@/lib/tracking/threeThings";
import { DayTabs } from "./DayTabs";

/** Today (#1462) opens on the factory: one sentence, each line's last working days against its target with its plan and its
 *  late orders, then what to do now and what the record still asks for. */
export function FactoryPage({ lines, d, records, floor, things, complete }: { lines: FactoryLine[]; d: PageDay; records: boolean; floor: boolean; /** They follow the page. */ things: ReactNode; complete: ReactNode }) {
  return (
    <Page>
      <Strip label="Today" views={<DayTabs here="factory" records={records} floor={floor} />} />
      <div className="plan-head factory-head"><h1>{factoryTitle(lines)}</h1><span className="hd-muted">Whole units finished each working day. The dashed line is the target</span></div>
      <div className="factory">
        <div className="factory-lines">{lines.map((l) => <LineCard key={l.line} l={l} d={d} />)}</div>
        <div className="factory-asks">{things}{complete}</div>
      </div>
    </Page>
  );
}

function LineCard({ l, d }: { l: FactoryLine; d: PageDay }) {
  return (
    <article className="tile" aria-label={LINE_NAME[l.line]}>
      <header><h2 className="sign-two"><LineSign line={l.line} size={40} />{LINE_NAME[l.line]}</h2>{l.late.orders ? <Link className="factory-late" href={dayHref(ordersHref("orders", l.line), d)}>{lateSays(l.late)}</Link> : <span className="hd-muted">{lateSays(l.late)}</span>}</header>
      <p className="factory-made"><b>{l.last ? formatFigure(l.last.made ?? 0) : "–"}</b><span>{lastSays(l.last)}{l.last?.target != null && <small>target {formatFigure(l.last.target)}</small>}</span></p>
      <DayBars days={l.days.map((x) => ({ day: x.day, value: x.made, line: x.target ?? undefined }))} />
      {l.plan ? <TileShare done={l.plan.done} of={l.plan.planned} says={planSays(l.plan)}
        label={<Link href={dayHref(planHref(l.line, l.plan.month), d)}>{l.plan.month || "Plan with no month"}{!l.plan.now && l.plan.left > 0 && ", still open"}</Link>} /> : <p className="hd-muted">No plan for this month yet</p>}
    </article>
  );
}

const OPENS: Record<Thing["kind"], string> = { late: "See the orders", ask: "See the request", queue: "See the station", paper: "See which" };
const COULD_NOT: Record<Thing["kind"], string> = { late: "the late orders", ask: "the requests", queue: "the queues", paper: "the papers" };
/** The three things of the day (R033), as the assistant says them. */
export function ThingsNow({ of, d }: { of: DayThings; d: PageDay }) {
  return (
    <section className="tile"><header><h2>Do this now</h2></header>
      {of.things.length > 0 ? <ol className="factory-things">{of.things.map((t, i) => (
        <li key={t.kind}><div><b>{t.title}</b><span>{t.says}</span></div><Link className={i === 0 ? "hd-btn hd-btn-main" : "hd-btn"} href={t.kind === "paper" ? t.href : dayHref(t.href, d)}>{OPENS[t.kind]}</Link></li>
      ))}</ol> : <p>Nothing is late, no request is past its day and every paper is in.</p>}
      {of.failed.length > 0 && <p className="hd-muted">Could not be read just now: {of.failed.map((k) => COULD_NOT[k]).join(", ")}. Refresh the page to try again.</p>}
    </section>
  );
}

/** What the day's own record still asks for: a figure each, and the list it opens. */
export function RecordAsks({ of, day, floor }: { of: ToComplete | null; day: string; floor: boolean }) {
  const href = useViewHref();
  const rows: [string, number | null, string][] = !of ? [] : [
    ["Rows that need your answer", of.look, href("look")], ...(floor ? [["Shifts with no attendance", of.people, href("attendance")] as [string, number | null, string]] : []),
    ["Rows on no order", of.outside, href("outside")], ["Papers not in", of.papers, href("machines")],
  ];
  return (
    <section className="tile"><header><h2>To complete {day}</h2></header>
      {of ? <ul className="factory-record">{rows.map(([label, n, to]) => <li key={label} data-quiet={!n || undefined}><Link href={to}>{label}</Link><b>{n === null ? "Not read" : formatFigure(n)}</b></li>)}</ul> : <p>The day&rsquo;s rows could not be read. Refresh the page to try again.</p>}
    </section>
  );
}
