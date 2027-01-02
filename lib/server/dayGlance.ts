import "server-only";
import { type ProductLine } from "@/lib/domain/lines";
import type { LateRow } from "@/lib/tracking/dayGlance";
import { planRoad, type PlanRoad } from "@/lib/tracking/planRoads";
import { linePlans, paceOf } from "./linePlans";
import { boardOfRun } from "./orderBoard";
import { lateList, wordsOf } from "./ordersByStation";
import { engineTracker, paperDay, reportFor } from "./tracking";

/** The late orders as Orders counts them and the month's plans as Plans says them (#1343), for the cards at the head of
 *  Today. Null = there is nothing to read. */
export async function lateAndRoads(day: string, lines: readonly ProductLine[]): Promise<{ late: LateRow[]; roads: PlanRoad[] } | null> {
  const own = paperDay(day).then((x) => reportFor(x, "full")), out = own.then((r) => r?.out ?? null);
  out.catch(() => {}); // its failure is own's, thrown below
  const [run, rep, pace, list] = await Promise.all([engineTracker(day), own, paceOf(day, out), lateList(day)]);
  if (!run || !rep || !list) return null;
  // the one late list over the board's open orders, as the Orders page takes them
  const late = lines.flatMap((line) => {
    const said = wordsOf(list.filter((o) => o.line === line));
    return boardOfRun(run, line, day).board.rows.flatMap((r) => { const l = said.get(r.mo.toUpperCase()); return l && r.held !== "closed" && r.required > 0 ? [{ line, daysLate: l.daysLate }] : []; });
  });
  return { late, roads: linePlans(run, lines, day, pace, String(rep.inp.settings.offDays ?? "")).map(planRoad) };
}
