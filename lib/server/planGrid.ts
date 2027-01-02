import "server-only";
import { monthTitle } from "@/lib/domain/dateSlicer";
import type { ProductLine } from "@/lib/domain/lines";
import { gridMonth, gridMonths, planGridOf, type PlanGrid } from "@/lib/domain/planGrid";
import { boardOfRun } from "./orderBoard";
import { engineTracker } from "./tracking";

// A month plan as a grid (#1459): Plans' first page, the assistant and the reports read it here. The figures are the
// Orders page's board of the same day's run.

export interface PlanGridFeed { /** Null = the line has no plan. */ grid: PlanGrid | null; /** The line's plans, the newest first. */ months: string[]; mtrTo: string | null }

/** A line's plan as of a day: the month asked, else the day's own, else the newest with units left. Null when nothing is recorded. */
export async function planGrid(day: string, line: ProductLine, month = ""): Promise<PlanGridFeed | null> {
  const run = await engineTracker(day);
  if (!run) return null;
  const { board } = boardOfRun(run, line, day, true), shown = gridMonth(board.rows, month, monthTitle(day));
  return { grid: shown === null ? null : planGridOf(board, shown, run.planSteps), months: gridMonths(board.rows), mtrTo: run.mtrTo };
}

/** Every plan of a line as a grid, the newest month first. */
export async function planGrids(day: string, line: ProductLine): Promise<PlanGrid[]> {
  const run = await engineTracker(day);
  if (!run) return [];
  const { board } = boardOfRun(run, line, day, true);
  return gridMonths(board.rows).map((m) => planGridOf(board, m, run.planSteps));
}
