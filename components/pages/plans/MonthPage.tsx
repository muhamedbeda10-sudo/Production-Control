"use client";

import type { CSSProperties, ReactNode } from "react";
import { Download } from "lucide-react";
import { Bridge, Button, Chart, DataTable, Empty, Link, LyingBars, Notice, PageBar, Section, Segmented, Status, useMedia, type Column } from "hadi-ui";
import { Page } from "@/components/pages/Page";
import { downloadWorkbook } from "@/components/downloadXlsx";
import { LineSign } from "@/components/pages/PartSign";
import { LateBar, LeftBar } from "@/components/pages/orders/Bars";
import { lineColor } from "@/components/pages/report/look";
import { PlansTabs } from "@/components/pages/plans/PlansTabs";
import { QuietHead } from "@/components/pages/QuietHead";
import { useOpen } from "@/components/pages/panel/useOpen";
import { useAddress } from "@/components/pages/useAddress";
import { formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import { hrefWithLine, LINE_NAME, lineParam, type ProductLine } from "@/lib/domain/lines";
import { HELD_LABEL } from "@/lib/domain/orderBoard";
import { ordersHref, plansHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { PlanCard, PlansOverview } from "@/lib/server/plansPage";
import type { WeekPlan } from "@/lib/tracking/planHistory";
import type { KindRow } from "@/lib/tracking/workRules";
import { lateTitle, perDay, queueTitle, roadsTitle, weekDaysTitle, weekTitle, type LateLine, type RoadState, type StationQueue } from "@/lib/tracking/planRoads";

const NONE = "–";
const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;
const STATE: Record<RoadState, { tone: "danger" | "success" | "neutral"; word: string }> = {
  none: { tone: "neutral", word: "No plan" }, unknown: { tone: "neutral", word: "Too few days" }, finished: { tone: "success", word: "Finished" },
  short: { tone: "danger", word: "Will not finish" }, finishes: { tone: "success", word: "Will finish" },
};
/** A plan's row under Every plan, with all that happened to it open beside it. */
const planHref = (r: { line: ProductLine; month: string }, d: PageDay, key: string) => dayHref(`${plansHref("all")}&month=${encodeURIComponent(r.month)}&plan=${encodeURIComponent(key)}`, d);
/** The plan's own orders, in one list. */
const ordersOf = (r: { line: ProductLine; month: string }, d: PageDay) => dayHref(`${ordersHref("order", r.line)}&month=${encodeURIComponent(r.month)}`, d);
/** The station in Orders, on the component its days are of (`whole` = all of it). */
const queueHref = (q: StationQueue, d: PageDay, whole = false) => dayHref(`${ordersHref("station", q.line)}&at=${q.station}${whole ? "" : `&find=${encodeURIComponent(q.find)}`}`, d);

/** Plans (#1325, ADR 0141, R016, R022, R023): will each line's month finish, what is left of the work by type, which
 *  station has the longest queue, and how the week goes. `late` = the late orders by day, `ended` = the weeks before:
 *  both come in after the page. */
export function MonthPage({ plan, d, late, ended }: { plan: PlansOverview; d: PageDay; late: ReactNode; ended: ReactNode }) {
  const open = useOpen(), phone = useMedia("(max-width: 640px)"), [ofRaw, setOf] = useAddress("of");
  const asked = lineParam(ofRaw), of = plan.types.find((t) => t.line === asked) ?? plan.types[0], over = plan.workDays <= 0;
  const known = plan.queues.filter((q) => q.days !== null), unknown = plan.queues.filter((q) => q.days === null), toCut = plan.toCut.filter((c) => c.components > 0);
  const grew = plan.roads.flatMap((r) => (r.plan?.grew ? [{ r, plan: r.plan, g: r.plan.grew }] : [])), week = plan.week, weekHref = dayHref(plansHref("week"), d);
  return (
    <Page>
      <QuietHead>Will the plan finish, and what changed in it?</QuietHead>
      <PageBar label="Plans: views" views={<PlansTabs here="month" d={d} week={plan.types.some((t) => t.line === "TR")} />}
        actions={<Button className="new-wide-only" icon={<Download size={16} aria-hidden />} onClick={() => void downloadWorkbook(sheets(plan), `Plans ${d.day}`)}>Excel</Button>} />
      <div className="new-today new-month">
        <Section title={roadsTitle(plan.roads)} note={over ? "No working day of the month is left" : `${some(plan.workDays, "working day")} left after ${formatDayShort(d.day)}`}>
          <div className="plan-lines">{plan.roads.map((r) => <LineCard key={r.line} road={r} over={over} end={plan.monthEnd} d={d} />)}</div>
          <p className="hd-muted new-foot">Made counts the month&apos;s own plan to date, the units the MTR took with no paper too. The pace is what the line finished over its last 7 recorded days, any order.</p>
          {plan.older.length > 0 && <p className="new-foot">Other months still open: {plan.older.map((p, i) => <span key={p.key}>{i > 0 && ", "}<Link href={planHref(p, d, p.key)}>{LINE_NAME[p.line]}, {p.month || "no month"}</Link> {formatFigure(p.left)} left</span>)}.</p>}
        </Section>
        {grew.length > 0 && (
          <Section title="How the plans came to what they ask for" note="Units on the month's plan, a step a day it changed">
            <div className="plan-lines">{grew.map(({ r, plan: p, g }) => (
              <article key={r.line} className="plan-card"><Bridge title={g.title} from={g.from} steps={g.steps} to={{ label: "The plan now", value: g.to }} better="less" /><p><Link href={planHref(r, d, p.key)}>What came, order by order</Link></p></article>
            ))}</div>
          </Section>
        )}
        <div className="plan-two">
          <Section title="What is left, by type" note="Every open order, older months too"
            end={plan.types.length > 1 && <Segmented label="Line" value={of.line} onChange={(v) => setOf(v)} options={plan.types.map((t) => ({ value: t.line, label: phone ? t.line : LINE_NAME[t.line] }))} />}>
            <DataTable label={`What is left, ${LINE_NAME[of.line]}`} zoom={false} noun={{ one: "type", other: "types" }} columns={kindColumns(of.line, d, phone, Math.max(1, ...of.rows.map((r) => r.late)))} rows={of.rows} rowKey={(r) => r.kind}
              empty={<Empty title="Nothing is left">Every order of this line is finished.</Empty>} />
          </Section>
          <Section title={plan.queuesAre === "failed" ? "The queues are not known just now" : plan.queuesAre === "early" ? `Nothing is recorded up to ${formatDayShort(d.day)}` : queueTitle(plan.queues)} note="Working days to clear what waits, by the slowest component">
            {plan.queuesAre === "failed" ? <Notice tone="warning">The queues could not be read. Refresh the page to try again.</Notice> : plan.queuesAre === "early" ? <p className="hd-muted new-foot">A queue is worked out from the papers. Pick a later day.</p> : known.length > 0 && (
              <LyingBars label="Working days to clear each station's queue" unit="days" items={known.map((q) => ({ label: phone ? q.short : `${q.label}: ${q.component.toLowerCase()}`, value: q.days! < 10 ? Math.round(q.days! * 10) / 10 : Math.round(q.days!), onOpen: () => open(queueHref(q, d)) }))} />
            )}
            {unknown.length > 0 && <p className="hd-muted new-foot">Nothing was made there in the last days, so its days are not known: {unknown.map((q, i) => <span key={q.label}>{i > 0 && "; "}{q.label}, <Link href={queueHref(q, d, true)}>{formatFigure(q.waiting)} waiting</Link></span>)}.</p>}
            {toCut.length > 0 && <p className="new-foot">Components not cut yet: {toCut.map((c, i) => <span key={c.line}>{i > 0 && ", "}{LINE_NAME[c.line]} <Link href={dayHref(`${ordersHref("station", c.line)}&at=Cut`, d)}>{formatFigure(c.components)}</Link></span>)}.</p>}
          </Section>
        </div>
        {week && (
          <Section title={weekTitle(week)} note={`Transformers: ${formatFigure(week.finished)} of ${formatFigure(week.asked)} components`} end={<Link href={weekHref}>Open the week, day by day</Link>}>
            <div className="plan-two">
              {week.days.length > 0 && <Chart title={weekDaysTitle(week)} unit="components" height={230} names figures={!phone} labels={week.days.map((x) => x.day)} onOpen={() => open(weekHref)}
                series={[{ name: "Asked for that day", values: week.days.map((x) => x.asked), plan: true }, { name: "Finished", values: week.days.map((x) => x.finished) }]} />}
              <div>
                {week.asked > week.finished && <><h3 className="plan-h3">What is left: {some(week.asked - week.finished, "component")}</h3>
                  <LyingBars label="What is left of the week's sheet" unit="components" items={[{ label: "From earlier weeks", value: week.before.asked - week.before.finished }, { label: "From this week", value: week.asked - week.finished - (week.before.asked - week.before.finished) }].map((x) => ({ ...x, onOpen: () => open(weekHref) }))} /></>}
                <p className="new-foot">{week.before.asked > 0 && `Earlier weeks ask for ${formatFigure(week.before.asked)} of it, ${formatFigure(week.before.finished)} finished. `}{ended}</p>
              </div>
            </div>
          </Section>
        )}
        {late}
      </div>
    </Page>
  );
}

function LineCard({ road: r, over, end, d }: { road: PlanCard; /** No working day of the month is left. */ over: boolean; end: string; d: PageDay }) {
  const s = STATE[r.state], name = LINE_NAME[r.line], says = Math.round(r.end ?? r.done), share = (n: number) => `${Math.min(100, (n / Math.max(1, r.planned)) * 100)}%`;
  return (
    <article className="plan-card" data-look-line={r.line}>
      <h3><span className="sign-two"><LineSign line={r.line} size={40} /><span><Link href={ordersOf(r, d)}>{name}</Link></span></span><Status tone={s.tone}>{over && r.state === "short" ? "Not finished" : s.word}</Status></h3>
      {r.state === "none" ? <p className="hd-muted">No order of this line is on the plan of {r.month}.</p> : (
        <>
          <p className="plan-end"><b>{formatFigure(says)}</b> <span className="hd-muted">of {formatFigure(r.planned)} {r.end === null || over ? "made to date" : `by ${formatDayShort(end)}, at this pace`}</span></p>
          {/* the line under it says the same in words */}
          <div className="plan-bar" aria-hidden style={{ "--plan": lineColor(r.line) } as CSSProperties}><i style={{ inlineSize: share(r.done) }} /><i data-expected style={{ inlineSize: share(Math.max(0, says - r.done)) }} /></div>
          <p>{r.left <= 0 ? "Every unit of the plan is made." : <>Made {formatFigure(r.done)}. {r.needs === null ? <>{formatFigure(r.left)} left and no working day</> : <>Needs <b>{perDay(r.needs)}</b> a working day</>}{r.pace === null || over ? "." : <>, makes <b>{perDay(r.pace)}</b>.</>}</>}</p>
          {r.plan && <p><Link href={planHref(r, d, r.plan.key)}>{r.plan.changes}</Link></p>}
        </>
      )}
    </article>
  );
}

function kindColumns(line: ProductLine, d: PageDay, /** What is left stands beside the type: a narrow screen shows no more. */ phone: boolean, /** The most late orders a type has: where a bar is full. */ most: number): Column<KindRow>[] {
  const figure = (id: string, header: string, value: (r: KindRow) => number, width: number): Column<KindRow> => ({ id, header, value, kind: "number", width });
  const plan: Column<KindRow>[] = [figure("orders", "Orders", (r) => r.orders, 78), { ...figure("planned", "Planned", (r) => r.planned, 85), hidden: true }, figure("made", "Made", (r) => r.made, 72)];
  const left: Column<KindRow>[] = [
    { ...figure("left", "Left", (r) => r.left, 130), cell: (r) => <LeftBar left={r.left} required={r.planned} line={line} /> },
    { ...figure("late", "Late", (r) => r.late, 90), cell: (r) => (r.late ? <LateBar days={r.late} full={most} /> : NONE) },
    { id: "most", header: "Most of it at", value: (r) => (r.most ? HELD_LABEL[r.most.held] : null), width: 150, cell: (r) => (r.most ? <span className="new-two"><span>{HELD_LABEL[r.most.held]}</span><span className="hd-muted">{some(r.most.units, "unit")}</span></span> : NONE) },
  ];
  return [
    { id: "kind", header: "Type", value: (r) => r.kind, width: phone ? 135 : 150, pinned: true, cell: (r) => <span className="sign-two"><LineSign line={line} size={26} /><span><Link href={dayHref(`${hrefWithLine("/orders", line)}&type=${encodeURIComponent(`${line}|${r.kind}`)}`, d)}><b>{r.kind}</b></Link></span></span> },
    ...(phone ? [...left, ...plan] : [...plan, ...left]),
  ];
}

/** The late orders at the end of each day of the month: is it getting better. */
export function LateDays({ days, recorded, lines }: { days: string[]; recorded: boolean; lines: LateLine[] }) {
  if (!lines.length) return <Section title={lateTitle(lines, days, recorded)} />;
  return (
    <Section title={lateTitle(lines, days, recorded)} note="Orders past their due day and not finished, at the end of each recorded day">
      <Chart bare kind="line" height={200} title="Late orders by day" labels={days.map((x) => formatDayShort(x))} series={lines.map((l) => ({ name: LINE_NAME[l.line], values: l.values }))} />
    </Section>
  );
}

/** The page as a file: the lines, the types and the queues, a sheet each. */
function sheets(plan: PlansOverview): { name: string; rows: Record<string, string | number>[] }[] {
  return [
    { name: "Month plans", rows: plan.roads.map((r) => ({ Line: LINE_NAME[r.line], "Month plan": r.month, Planned: r.planned, Made: r.done, Left: r.left, "Needs a working day": r.needs === null ? "" : Math.round(r.needs * 10) / 10, "Makes a working day": r.pace === null ? "" : Math.round(r.pace * 10) / 10, "By the month's end": r.end === null ? "" : Math.round(r.end), State: STATE[r.state].word, Orders: r.plan?.changes ?? "" })) },
    { name: "By type", rows: plan.types.flatMap((t) => t.rows.map((r) => ({ Line: LINE_NAME[t.line], Type: r.kind, Orders: r.orders, Planned: r.planned, Made: r.made, Left: r.left, Late: r.late }))) },
    { name: "Queues", rows: plan.queues.map((q) => ({ Line: LINE_NAME[q.line], Station: q.stage, "Working days to clear": q.days === null ? "" : Math.round(q.days * 10) / 10, "Slowest component": q.component, "Its units waiting": q.units, "Components waiting there": q.waiting })) },
  ];
}

/** The weeks before the one on the page: what each ended at. */
export function EndedAt({ weeks }: { weeks: WeekPlan[] }) {
  const ended = weeks.filter((w) => w.asked > 0);
  if (!ended.length) return null;
  return <span className="hd-muted">{ended.map((w, i) => `${i ? "week" : "Week"} ${w.week} ended at ${formatPercent(w.finished / w.asked)} (${formatFigure(w.finished)} of ${formatFigure(w.asked)})`).join(", ")}.</span>;
}
