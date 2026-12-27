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
export const bomsOnPlan = (run: Run, day: string): { line: ProductLine; bom: string }[] => PRODUCT_LINES.flatMap((line) => [...new Set(ordersOf(run, line, day).map((r) => r.bom).filter(Boolean))].map((bom) => ({ line, bom })));

/** The plan's BoM of a recorded row (#1398): of the order it was placed on, else of the first open order of the FG it
 *  names (a box paper writes the FG, which the plan makes under a BoM name), else what the paper wrote. "" = none. */
type BomOf = (e: Pick<LogEntry, "line" | "bom" | "fg" | "mo" | "placedMo" | "placedOn">) => string;
const kept = new WeakMap<Run, Map<string, BomOf>>();
export function planBomOf(run: Run, day: string): BomOf {
  const days = kept.get(run) ?? new Map<string, BomOf>(), was = days.get(day);
  if (was) return was;
  const of = readBoms(run, day);
  days.set(day, of); kept.set(run, days);
  return of;
}
function readBoms(run: Run, day: string): BomOf {
  const byMo = new Map<string, string>(), byFg = new Map<string, { bom: string; open: boolean }>(), known = new Set<string>();
  const fgOf = new Map(run.lv.map((r) => [norm(r.mo), r.fgCode ?? ""]));
  for (const line of PRODUCT_LINES) for (const r of ordersOf(run, line, day)) {
    byMo.set(norm(r.mo), r.bom); known.add(`${line}|${norm(r.bom)}`);
    const fg = fgOf.get(norm(r.mo)), key = `${line}|${norm(fg ?? "")}`, was = byFg.get(key), open = r.held !== "closed";
    if (fg && r.bom && (!was || (open && !was.open))) byFg.set(key, { bom: r.bom, open });
  }
  return (e) => {
    const wrote = e.bom.trim() || e.fg.trim();
    if (wrote && known.has(`${e.line}|${norm(wrote)}`)) return wrote;
    return byMo.get(norm(e.placedMo || e.mo)) || byMo.get(norm(e.placedOn?.[0]?.mo ?? "")) || byFg.get(`${e.line}|${norm(e.fg.trim() || wrote)}`)?.bom || wrote;
  };
}
