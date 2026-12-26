"use client";

import { useMemo } from "react";
import { Chart, Figure, Figures, Link, LyingBars, Notice, Section, Status, useMedia } from "hadi-ui";
import { useRouter } from "next/navigation";
import { TellStory } from "@/components/pages/helpers";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { hrefWithLine, LINE_NAME } from "@/lib/domain/lines";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { DashboardPlan } from "@/lib/server/dashboardPage";
import { perDay, queueTitle, roadsTitle, type PlanRoad, type RoadState, type StationQueue } from "@/lib/tracking/monthDashboard";
import { dashboardStory } from "@/lib/tracking/pageStories";

const STATE: Record<RoadState, { tone: "danger" | "success" | "neutral"; word: string }> = {
  none: { tone: "neutral", word: "No plan" }, unknown: { tone: "neutral", word: "Too few days" }, finished: { tone: "success", word: "Finished" },
  short: { tone: "danger", word: "Will not finish" }, finishes: { tone: "success", word: "Will finish" },
};
const planHref = (r: PlanRoad, d: PageDay) => dayHref(`${hrefWithLine("/orders", r.line)}&view=plans&month=${encodeURIComponent(r.month)}`, d);
/** The station in Orders, on the component its days are of (`whole` = all of it). */
const queueHref = (q: StationQueue, d: PageDay, whole = false) => dayHref(`${hrefWithLine("/orders", q.line)}&at=${q.station}${whole ? "" : `&find=${encodeURIComponent(q.component)}`}`, d);

/** The month's plan of each line, and the queue of each station, as of the day (#1320, R016, R022 to R024). */
export function PlanPart({ plan, d }: { plan: DashboardPlan; d: PageDay }) {
  const router = useRouter(), phone = useMedia("(max-width: 640px)"), end = plan.days.at(-1)!, over = plan.workDays <= 0, known = plan.queues.filter((q) => q.days !== null), unknown = plan.queues.filter((q) => q.days === null);
  const story = useMemo(() => dashboardStory(plan.roads.map((r) => ({ road: r, href: planHref(r, d) })), known.slice(0, 1).map((q) => ({ queue: q, href: queueHref(q, d) }))), [plan, d]); // eslint-disable-line react-hooks/exhaustive-deps -- `known` is of the plan
  return (
    <>
      <TellStory page="dashboard" story={story} />
      <Section title={roadsTitle(plan.roads)} note={plan.workDays ? `${formatFigure(plan.workDays)} working day${plan.workDays === 1 ? "" : "s"} left after ${formatDayShort(d.day)}` : "No working day of the month is left"} end={<Key />}>
        <div className="dash-lines">{plan.roads.map((r) => <LineCard key={r.line} road={r} over={over} days={plan.days} end={end} d={d} />)}</div>
        <p className="hd-muted new-foot">Finished counts the month&apos;s own plan to date, the units the MTR took with no paper too. The pace is what the line finished over its last 7 recorded days, any order.</p>
      </Section>
      <Section title={plan.queuesAre === "failed" ? "The stations' queues are not known just now" : plan.queuesAre === "early" ? `Nothing is recorded up to ${formatDayShort(d.day)}` : queueTitle(plan.queues)} note={`As of ${formatDayShort(d.day)}: working days to clear what waits at each station, the component that takes longest there`}>
        {plan.queuesAre === "failed" ? <Notice tone="warning">The queues could not be read. Refresh the page to try again.</Notice> : plan.queuesAre === "early" ? <p className="hd-muted new-foot">A queue is worked out from the papers. Pick a later day.</p> : known.length > 0 && (
          <LyingBars label="Working days to clear each station's queue" unit="days" items={known.map((q) => ({ label: phone ? q.short : `${q.label}, ${q.component}`, value: Math.round(q.days! * 10) / 10, onOpen: () => router.push(queueHref(q, d)) }))} />
        )}
        {unknown.length > 0 && <p className="hd-muted new-foot">Nothing was made there in the last days, so its days are not known: {unknown.map((q, i) => <span key={q.label}>{i > 0 && "; "}{q.label}, <Link href={queueHref(q, d, true)}>{formatFigure(q.waiting)} waiting</Link></span>)}.</p>}
        <Figures label="Components not cut yet">{plan.toCut.map((c) => <Figure key={c.line} value={formatFigure(c.components)} label={`${LINE_NAME[c.line]}: components not cut yet`} href={dayHref(`${hrefWithLine("/orders", c.line)}&at=Cut`, d)} />)}</Figures>
      </Section>
    </>
  );
}

function Key() {
  return <span className="dash-key">{[["finished", "Finished"], ["needed", "Needed by each day"], ["expected", "At this pace"]].map(([k, w]) => <span key={k}><i data-of={k} aria-hidden />{w}</span>)}</span>;
}

function LineCard({ road: r, over, days, end, d }: { road: PlanRoad; /** No working day of the month is left. */ over: boolean; days: string[]; end: string; d: PageDay }) {
  const s = STATE[r.state], name = LINE_NAME[r.line];
  return (
    <article className="dash-card">
      <h3><Link href={planHref(r, d)}>{name}</Link><Status tone={s.tone}>{over && r.state === "short" ? "Not finished" : s.word}</Status></h3>
      {r.state === "none" ? <p className="hd-muted">No order of this line is on the plan of {r.month}.</p> : (
        <>
          <p className="dash-end"><b>{formatFigure(Math.round(r.end ?? r.done))}</b> <span className="hd-muted">of {formatFigure(r.planned)} {r.end === null || over ? "finished to date" : `by ${formatDayShort(end)}, at this pace`}</span></p>
          <div className="month-plan">
            <Chart bare kind="line" height={190} title={`${name}: the plan of ${r.month}`} labels={days.map((x) => formatDayShort(x))} series={[
              { name: "Finished", as: "area", values: r.finished }, { name: "At this pace", as: "line", values: r.expected.map((v) => (v === null ? null : Math.round(v))) },
              { name: "Needed by each day", as: "line", tone: "neutral", values: r.needed.map((v) => (v === null ? null : Math.round(v))) },
            ]} />
          </div>
          <p>{r.left <= 0 ? "Every unit of the plan is finished." : <>{r.needs === null ? <>{formatFigure(r.left)} left and no working day</> : <>Needs <b>{perDay(r.needs)}</b> a working day</>}{r.pace === null || over ? "." : <>, makes <b>{perDay(r.pace)}</b>.</>}</>}</p>
        </>
      )}
    </article>
  );
}
