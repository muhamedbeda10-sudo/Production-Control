import "server-only";
import { monthTitle } from "@/lib/domain/dateSlicer";
import { monthLabelSortKey } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";
import { gridMonth } from "@/lib/domain/planGrid";
import { factoryLine, type FactoryLine, FACTORY_DAYS, type OpenPlan } from "@/lib/tracking/factoryDay";
import { dashboardTrendOf } from "./dashboardTrend";
import { lateAndRoads } from "./dayGlance";
import { logError } from "./errorLog";
import { owedCount, owedPapers } from "./machinePapers";
import { boardOfRun } from "./orderBoard";
import { countsOf, recordsFeed } from "./recordsPage";
import { engineTracker, noAttendanceOfDay } from "./tracking";

/** What is still to do about the day's own papers; null = it could not be read. */
export interface ToComplete { /** Rows that need an answer, and rows on no order. */ look: number; outside: number; /** Shifts with no attendance. */ people: number | null; /** Papers not in. */ papers: number | null }

/** The factory on a day (#1462): every figure is one the Report, Orders or Plans shows. Null while nothing is recorded. */
export async function factoryDay(day: string, lines: readonly ProductLine[]): Promise<FactoryLine[] | null> {
  // two more than are shown, so that a week's day off leaves as many working days
  const [run, trend, got] = await Promise.all([engineTracker(day), dashboardTrendOf(day, FACTORY_DAYS + 2), lateAndRoads(day, lines)]);
  if (!run || !trend || !got) return null;
  return lines.map((line) => factoryLine(line, trend.find((t) => t.line === line)?.points ?? [], got.late, openPlan(line, boardOfRun(run, line, day, true).board.rows, day), got.roads.find((r) => r.line === line)));
}
/** The plan the line works on that day: a month still to come is not open yet, so it is no plan to be behind on. */
function openPlan(line: ProductLine, all: Parameters<typeof gridMonth>[0], day: string): OpenPlan | undefined {
  const now = monthTitle(day), rows = all.filter((r) => monthLabelSortKey(r.months[0] ?? "") <= monthLabelSortKey(now)), month = gridMonth(rows, "", now);
  if (month === null) return undefined;
  const mine = rows.filter((r) => r.required > 0 && (r.months[0] ?? "") === month), planned = mine.reduce((n, r) => n + r.required, 0), left = mine.filter((r) => r.held !== "closed").reduce((n, r) => n + r.left, 0);
  return { line, month, planned, left, done: Math.max(0, planned - left) };
}

/** What the day's record still asks for, as Today's own lists count it. */
export async function toComplete(day: string, floor: boolean): Promise<ToComplete | null> {
  const failed = (what: string) => (e: unknown) => { logError(`[today] ${what} failed`, e); return null; };
  const [feed, people, owed] = await Promise.all([recordsFeed(day, day).catch(failed("the day's rows")), floor ? noAttendanceOfDay(day).catch(failed("the attendance")) : null, owedPapers(day).catch(failed("the papers"))]);
  if (!feed) return null;
  const { look, outside } = countsOf(feed, "full");
  return { look, outside, people: people?.length ?? null, papers: owed && owedCount(owed) };
}
