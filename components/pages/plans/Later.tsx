"use client";

import { Chart, Section } from "hadi-ui";
import { formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import { LINE_NAME } from "@/lib/domain/lines";
import type { WeekPlan } from "@/lib/tracking/planHistory";
import type { PlansOverview } from "@/lib/server/plansPage";
import { lateTitle, weekDaysTitle, type LateLine } from "@/lib/tracking/planRoads";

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

/** The week in work, day by day: what each day asked and what of it is finished. */
export const WeekDays = ({ week, phone, onOpen }: { week: NonNullable<PlansOverview["week"]>; phone: boolean; onOpen: () => void }) => (
  <Chart title={weekDaysTitle(week)} unit="components" height={230} names figures={!phone} labels={week.days.map((x) => x.day)} onOpen={onOpen}
    series={[{ name: "Asked for that day", values: week.days.map((x) => x.asked), plan: true }, { name: "Finished", values: week.days.map((x) => x.finished) }]} />
);
