// The factory on a day (#1462): each line's whole units finished on its last working days beside each day's own target,
// how far its plan has got, and its late orders. No figure of its own: the days are the report's "Units made by day", the
// late orders and the pace are Orders' and Plans'. What stands here once is how they are laid side by side and the one
// sentence over them. Pure.
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_WORD, type ProductLine } from "@/lib/domain/lines";
import type { PlanRoad, RoadState } from "./planRoads";
import { perDay } from "./planRoads";
import type { TrendPoint } from "./dashboardTrend";
import { joined } from "./workRules";

/** The working days a card shows. */
export const FACTORY_DAYS = 7;
export interface OpenPlan { line: ProductLine; month: string; planned: number; done: number; left: number }
export interface FactoryLine {
  line: ProductLine;
  /** The last working days, a day off left out unless something was made on it. */ days: Pick<TrendPoint, "day" | "made" | "target">[];
  /** The last of them with a paper of the line. */ last: Pick<TrendPoint, "day" | "made" | "target"> | null;
  late: { orders: number; oldest: number };
  /** The plan the line works on: the day's month, else its newest plan with units left. */
  plan: (Omit<OpenPlan, "line"> & { /** False = a month that is over. */ now: boolean; state: RoadState; needs: number | null; pace: number | null }) | null;
}

export function factoryLine(line: ProductLine, points: readonly TrendPoint[], late: readonly { line: ProductLine; daysLate: number }[], plan: OpenPlan | undefined, road: PlanRoad | undefined): FactoryLine {
  const days = points.filter((p) => p.state !== "off").slice(-FACTORY_DAYS).map(({ day, made, target }) => ({ day, made, target })), mine = late.filter((r) => r.line === line);
  const now = !!road && road.state !== "none" && road.month === plan?.month;
  return {
    line, days, last: days.findLast((p) => p.made !== null) ?? null, late: { orders: mine.length, oldest: Math.max(0, ...mine.map((r) => r.daysLate)) },
    plan: plan && plan.planned > 0 ? { month: plan.month, planned: plan.planned, done: plan.done, left: plan.left, now, state: now ? road.state : plan.left > 0 ? "short" : "finished", needs: now ? road.needs : null, pace: now ? road.pace : null } : null,
  };
}

/** How the lines stand with their plans, in one sentence. A plan is behind when its month will not be met at the pace
 *  (R016), or is over with units left. */
export function factoryTitle(lines: readonly Pick<FactoryLine, "line" | "plan">[]): string {
  const plans = lines.filter((l) => l.plan), of = (s: RoadState) => plans.filter((l) => l.plan!.state === s), behind = of("short"), words = (x: typeof plans) => joined(x.map((l) => LINE_WORD[l.line]));
  if (!plans.length) return "No line has a plan yet";
  if (behind.length === plans.length && plans.length > 1) return plans.length === 3 ? "All three lines are behind their plan" : "Both lines are behind their plan";
  if (behind.length) return `The ${words(behind)} are behind their plan`;
  const unknown = of("unknown");
  if (unknown.length) return `Too few recorded days to say how the ${words(unknown)} stand`;
  return plans.length > 1 ? "Every line keeps to its plan" : `The ${words(plans)} keep to their plan`;
}
/** A line's late orders in a few words. */
export const lateSays = (l: FactoryLine["late"]): string => (l.orders ? `${formatFigure(l.orders)} late, oldest ${formatFigure(l.oldest)} day${l.oldest === 1 ? "" : "s"}` : "No order is late");
/** What a line's plan asks for now. */
export function planSays(p: NonNullable<FactoryLine["plan"]>): string {
  if (p.left <= 0) return "Finished";
  if (!p.now || p.needs === null) return `${formatFigure(p.left)} left`;
  return `Needs ${perDay(p.needs)} a day${p.pace === null ? "" : `, makes ${perDay(p.pace)}`}`;
}
/** The day's own figure in words: "finished 31 Dec". */
export const lastSays = (l: FactoryLine["last"]): string => (l ? `finished ${formatDayShort(l.day)}` : "No paper of the last days yet");
