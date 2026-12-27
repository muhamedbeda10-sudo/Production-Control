import "server-only";
import { orderBoardOf } from "@/lib/domain/orderBoard";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { rowsOfLine } from "@/lib/domain/lv";
import { norm } from "@/lib/tracking/partsMap";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { duesOf } from "./orderBoard";
import type { engineTracker } from "./tracking";

type Run = NonNullable<Awaited<ReturnType<typeof engineTracker>>>;
const ordersOf = (run: Run, line: ProductLine, day: string) => orderBoardOf(line, day, { tr: line === "TR" ? run.tr : [], lv: line === "TR" ? [] : rowsOfLine(run.lv, line) }, duesOf(run, line)).rows;

/** Every BoM the plans hold, each once. */
export const bomsOnPlan = (run: Run, day: string): PlanBom[] => PRODUCT_LINES.flatMap((line) => [...new Set(ordersOf(run, line, day).map((r) => r.bom).filter(Boolean))].map((bom) => ({ line, bom })));

/** A BoM on its own line: a row's line is what its paper reads as, and an LV paper can read as a transformer's. */
export interface PlanBom { line: ProductLine; bom: string }
type Asked = Pick<LogEntry, "line" | "bom" | "fg" | "mo" | "placedMo" | "placedOn">;
export type BomOf = (e: Asked) => PlanBom;
const kept = new WeakMap<Run, Map<string, BomOf>>();

/** The plan's BoM of a recorded row (#1398): of the order its pieces were placed on, else what it wrote when the plan knows it, else
 *  of the order it names, else of the first open order of the FG it names (a box paper writes the FG, which the plan makes under a BoM name), else
 *  what the paper wrote. An empty BoM = none. */
export function planBomOf(run: Run, day: string): BomOf {
  const days = kept.get(run) ?? new Map<string, BomOf>(), was = days.get(day);
  if (was) return was;
  const of = readBoms(run, day);
  days.set(day, of); kept.set(run, days);
  return of;
}
function readBoms(run: Run, day: string): BomOf {
  const byMo = new Map<string, PlanBom>(), byFg = new Map<string, { at: PlanBom; open: boolean }>(), known = new Set<string>();
  const fgOf = new Map(run.lv.map((r) => [norm(r.mo), r.fgCode ?? ""]));
  for (const line of PRODUCT_LINES) for (const r of ordersOf(run, line, day)) {
    const at = { line, bom: r.bom }, fg = fgOf.get(norm(r.mo)), key = `${line}|${norm(fg ?? "")}`, was = byFg.get(key), open = r.held !== "closed";
    if (r.bom) { byMo.set(norm(r.mo), at); known.add(`${line}|${norm(r.bom)}`); }
    if (fg && r.bom && (!was || (open && !was.open))) byFg.set(key, { at, open });
  }
  return (e) => {
    const wrote = e.bom.trim() || e.fg.trim(), own = { line: e.line, bom: wrote };
    const on = byMo.get(norm(e.placedOn?.[0]?.mo ?? ""));
    if (on) return on;
    if (wrote && known.has(`${e.line}|${norm(wrote)}`)) return own;
    return byMo.get(norm(e.placedMo || e.mo)) ?? byFg.get(`${e.line}|${norm(e.fg.trim() || wrote)}`)?.at ?? own;
  };
}
