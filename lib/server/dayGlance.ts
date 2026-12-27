import "server-only";
import { type ProductLine } from "@/lib/domain/lines";
import { callOf, typeOf } from "@/lib/domain/orderCalls";
import { lateGlance, type DayGlance } from "@/lib/tracking/dayGlance";
import { planRoad } from "@/lib/tracking/planRoads";
import { logError } from "./errorLog";
import { linePlans, paceOf } from "./linePlans";
import { boardOfRun } from "./orderBoard";
import { lateList } from "./ordersByStation";
import { engineTracker, paperDay, reportFor } from "./tracking";

/** The late orders as Orders counts them and the month's plans as Plans says them, for the cards at the head of Today
 *  (#1343). They follow the page: null = they could not be read. */
export async function dayGlance(day: string, lines: readonly ProductLine[]): Promise<DayGlance | null> {
  try {
    const own = paperDay(day).then((x) => reportFor(x, "full")), out = own.then((r) => r?.out ?? null);
    out.catch(() => {}); // its failure is own's, handled below
    const [run, rep, pace, list] = await Promise.all([engineTracker(day), own, paceOf(day, out), lateList(day)]);
    if (!run || !rep || !list) return null;
    const said = new Set(list.filter((o) => o.reason).map((o) => `${o.line}|${o.mo.toUpperCase()}`));
    const late = lines.flatMap((line) => boardOfRun(run, line, day).board.rows.filter((r) => r.late).map((r) => ({ line, type: typeOf(line, r.kva), left: r.left, daysLate: r.daysLate ?? 0, to: callOf(r), reason: said.has(`${line}|${r.mo.toUpperCase()}`) })));
    return { late: lateGlance(late, lines), roads: linePlans(run, lines, day, pace, String(rep.inp.settings.offDays ?? "")).map(planRoad) };
  } catch (e) { logError("[today] the late orders and the plans failed", e); return null; }
}
