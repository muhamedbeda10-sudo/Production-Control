"use client";

import { Chart, Section } from "hadi-ui";
import { formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import { LINE_NAME } from "@/lib/domain/lines";
import type { WeekPlan } from "@/lib/tracking/planHistory";
import { lateTitle, type LateLine } from "@/lib/tracking/planRoads";

// What the month's page draws after itself: each reads another day's run, so it comes with its own figures.

/** The late orders at the end of each day of the month: is it getting better. */
export function LateDays({ days, recorded, lines }: { days: string[]; recorded: boolean; lines: LateLine[] }) {
  if (!lines.length) return <Section title={lateTitle(lines, days, recorded)} />;
  return (
    <Section title={lateTitle(lines, days, recorded)} note="Orders past their due day and not finished, at the end of each recorded day">
      <Chart bare kind="line" height={200} title="Late orders by day" labels={days.map((x) => formatDayShort(x))} series={lines.map((l) => ({ name: LINE_NAME[l.line], values: l.values }))} />
    </Section>
  );
}

/** The weeks before the one on the page: what each ended at. */
export function EndedAt({ weeks }: { weeks: WeekPlan[] }) {
  const ended = weeks.filter((w) => w.asked > 0);
  if (!ended.length) return null;
  return <span className="hd-muted">{ended.map((w, i) => `${i ? "week" : "Week"} ${w.week} ended at ${formatPercent(w.finished / w.asked)} (${formatFigure(w.finished)} of ${formatFigure(w.asked)})`).join(", ")}.</span>;
}
