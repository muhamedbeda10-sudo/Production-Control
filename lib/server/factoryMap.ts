import "server-only";
import type { ProductLine } from "@/lib/domain/lines";
import { stationListOf, type StationCount, type StationRow } from "@/lib/domain/stationList";
import { factoryMap, type MapLine, type StationLoad } from "@/lib/tracking/factoryMap";
import { bottlenecksView } from "./componentFlow";
import { logError } from "./errorLog";
import { boardOfRun } from "./orderBoard";
import { engineTracker, paperDay } from "./tracking";

/** A station's count, and the components it is of. */
function loadOf(s: StationCount, rows: readonly StationRow[]): StationLoad {
  const by = new Map<string, number>();
  for (const r of rows) if (r.station === s.station && !r.toMake && r.ready > 0) by.set(r.part, (by.get(r.part) ?? 0) + r.ready);
  return { station: s.station, ready: s.ready, parts: [...by].map(([part, units]) => ({ part, units })).sort((a, b) => b.units - a.units) };
}

/** Failed = the queues could not be read; early = no day is recorded up to the one asked. */
export interface MapOfDay { lines: MapLine[]; are: "read" | "failed" | "early" }
/** The map of the stations on a day (R023, #1346): what waits as Orders by station counts it, its days by the flow. */
export async function mapOfDay(day: string, lines: readonly ProductLine[]): Promise<MapOfDay> {
  const [run, flow] = await Promise.all([engineTracker(day), bottlenecksView(await paperDay(day)).catch((e: unknown) => { logError("[map] the queues failed", e); return undefined; })]);
  if (!run || !flow) return { lines: [], are: flow === undefined ? "failed" : "early" };
  return { are: "read", lines: factoryMap(lines.map((line) => { const list = stationListOf(boardOfRun(run, line, day).board, new Map()); return { line, loads: list.stations.map((s) => loadOf(s, list.rows)) }; }), flow.rows) };
}
