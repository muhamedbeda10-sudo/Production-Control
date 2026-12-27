import "server-only";
import { type ProductLine } from "@/lib/domain/lines";
import { callOf, typeOf } from "@/lib/domain/orderCalls";
import { lateGlance, type DayGlance } from "@/lib/tracking/dayGlance";
import { planRoad } from "@/lib/tracking/planRoads";
import { logError } from "./errorLog";
import { linePlans, paceOf } from "./linePlans";
import { boardOfRun } from "./orderBoard";
import { lateList, wordsOf } from "./ordersByStation";
import { engineTracker, paperDay, reportFor } from "./tracking";

/** The late orders as Orders counts them and the month's plans as Plans says them, for the cards at the head of Today
 *  (#1343). They follow the page: null = they could not be read. */
export async function dayGlance(day: string, lines: readonly ProductLine[]): Promise<DayGlance | null> {
  try {
    const own = paperDay(day).then((x) => reportFor(x, "full")), out = own.then((r) => r?.out ?? null);
    out.catch(() => {}); // its failure is own's, handled below
    const [run, rep, pace, list] = await Promise.all([engineTracker(day), own, paceOf(day, out), lateList(day)]);
    if (!run || !rep || !list) return null;
    // the one late list over the board's open orders, as the Orders page takes them
    const late = lines.flatMap((line) => {
      const said = wordsOf(list.filter((o) => o.line === line));
      return boardOfRun(run, line, day).board.rows.flatMap((r) => { const l = said.get(r.mo.toUpperCase()); return l && r.held !== "closed" && r.required > 0 ? [{ line, type: typeOf(line, r.kva), left: r.left, daysLate: l.daysLate, to: callOf(r), reason: !!l.reason }] : []; });
    });
    return { late: lateGlance(late, lines), roads: linePlans(run, lines, day, pace, String(rep.inp.settings.offDays ?? "")).map(planRoad) };
  } catch (e) { logError("[today] the late orders and the plans failed", e); return null; }
}
