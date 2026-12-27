"use client";

import type { ReactNode } from "react";
import { PartSign, partDrawing } from "@/components/pages/PartSign";
import { Gauge, Tile, TileBars, Tiles } from "@/components/pages/Tile";
import { stepWord } from "@/components/pages/plans/WeekReality";
import { formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import { itemLabel } from "@/lib/domain/orderBoard";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";
import type { WeekReality } from "@/lib/domain/weekReality";
import type { WeekPlan } from "@/lib/tracking/planHistory";

// The week in drawings over its table (#1343): how much is finished, what of the rest fits, which stations are full first,
// and how the weeks before it ended. The figures are the plan's own and lib/tracking/weekReality.ts's.

/** The full stations and the weeks a card names; the rest is in the rows and in Every plan. */
const NAMED = 3;
const components = (n: number) => `component${n === 1 ? "" : "s"}`;

export function WeekCards({ plan, real, day, weeks }: { plan: WeeklyPlanTracker; /** undefined = still being read, null = not the week in work. */ real: WeekReality | null | undefined; day: string; /** How the weeks before it ended: a card of its own. */ weeks: ReactNode }) {
  const share = plan.req > 0 ? plan.covered / plan.req : null;
  return (
    <div className="week-cards">
      <Tiles label={`Week ${plan.planNo} in short`}>
        <Tile title={`Week ${plan.planNo}${plan.planNo === plan.currentPlanNo ? " so far" : `, made to ${formatDayShort(day)}`}`}>
          <Gauge share={share} color="var(--hd-success-fill)" says={share === null ? undefined : formatPercent(share)}><span>{formatFigure(plan.covered)} of {formatFigure(plan.req)} {components(plan.req)} finished</span></Gauge>
        </Tile>
        {real === undefined ? <Tile title="What fits this week" note="Being worked out" /> : real && real.left > 0 ? <Fits r={real} /> : <ByDay plan={plan} />}
        {real && real.over.length > 0 && (
          <Tile title="Full first" note={`Not reached by ${formatDayShort(real.until)}`}>
            <TileBars tone="warning" items={real.over.slice(0, NAMED).map((o) => { const sign = partDrawing(itemLabel(o.item)); return { key: `${o.item}|${o.step}`, value: o.units, label: <span className="sign-two">{sign && <PartSign of={sign} size={26} />}<span>{itemLabel(o.item)}, {stepWord(o.item, o.step)}</span></span> }; })} />
          </Tile>
        )}
        {weeks}
      </Tiles>
    </div>
  );
}

/** What is left, by what the stations reach by the week's end. */
function Fits({ r }: { r: WeekReality }) {
  const silent = r.unknown + r.made + r.offPlan, short = r.left - silent - r.fits, parts = [{ key: "fits", n: r.fits, word: "fit" }, { key: "short", n: short, word: "do not fit" }, { key: "unknown", n: r.unknown, word: "have too few papers to say" }, { key: "made", n: r.made, word: "finished on their orders already" }, { key: "offPlan", n: r.offPlan, word: "of orders on no month plan" }].filter((x) => x.n > 0);
  return (
    <Tile title={short <= 0 && r.fits > 0 && silent > 0 ? `${formatFigure(r.fits)} fit by ${formatDayShort(r.until)}` : short > 0 ? `${formatFigure(short)} will not fit by ${formatDayShort(r.until)}` : r.fits > 0 ? `What is left fits by ${formatDayShort(r.until)}` : "What fits is not known"} note={`Of the ${formatFigure(r.left)} ${components(r.left)} left`}
      foot={r.delay.days !== null && r.delay.days > 0 && <>Things leave about {formatFigure(r.delay.days)} day{r.delay.days === 1 ? "" : "s"} after the sheet&apos;s day.</>}>
      <div className="week-fits" aria-hidden>{parts.map((x) => <i key={x.key} data-is={x.key} style={{ flexGrow: x.n }} />)}</div>
      <ul className="week-says">{parts.map((x) => <li key={x.key} data-is={x.key}><b>{formatFigure(x.n)}</b> {x.word}</li>)}</ul>
    </Tile>
  );
}

/** A week that is over, or one with nothing left: how each of its days ended. */
function ByDay({ plan }: { plan: WeeklyPlanTracker }) {
  const days = plan.days.filter((x) => x.req > 0 && !x.iso.endsWith("-balance"));
  if (!days.length) return null;
  return <Tile title="Day by day" note="Finished of what each day asked"><TileBars tone="brand" most={1} says={formatPercent} items={days.map((x) => ({ key: x.iso, label: formatDayShort(x.iso), value: x.covered / x.req }))} /></Tile>;
}

/** What the weeks before the one on the page ended at, the newest first; a week that is over says its own end first, on the
 *  day the next sheet took its place (its first card counts to the page's day). */
export function EndedCard({ weeks, week }: { weeks: WeekPlan[]; week: number }) {
  const over = weeks.filter((w) => w.asked > 0), own = over.find((w) => w.week === week), ended = over.filter((w) => w.week < week).sort((a, b) => b.week - a.week).slice(0, NAMED);
  const counts = (w: WeekPlan) => `${formatFigure(w.finished)} of ${formatFigure(w.asked)}`;
  return (
    <>
      {own && <Tile title={`Week ${week} ended at ${formatPercent(own.finished / own.asked)}`} note={`${counts(own)} when week ${own.replacedBy} came`} />}
      {ended.length > 0 && <Tile title="How earlier weeks ended" note="Finished of what the sheet asked"><TileBars tone="brand" most={1} says={formatPercent} items={ended.map((w) => ({ key: String(w.week), label: <span className="new-two"><span>Week {w.week}</span><small className="hd-muted">{counts(w)}</small></span>, value: w.finished / w.asked }))} /></Tile>}
    </>
  );
}
