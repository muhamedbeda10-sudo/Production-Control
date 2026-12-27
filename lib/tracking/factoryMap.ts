// The map of the factory (#1346; R023, docs/system.md): each line's stations in the order of the work, how many working days
// of work wait at each, of which component, and how sure that is. The days are stationQueues' (planRoads.ts), what waits is
// Orders' own count; the limits stand in lib/domain/rules/queues.ts. Nothing is worked out twice here. Pure.
import { formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { howSure, queueLength, QUEUE_LIMITS, type QueueLength } from "@/lib/domain/rules/queues";
import { STATION_LABEL, type Station } from "@/lib/domain/stationList";
import { plural } from "./orderNeeds";
import type { StationQueue } from "./planRoads";

/** What Orders by station has at a station: the pieces it can take now, and the component most of them are of. */
export interface StationLoad { station: Station; ready: number; top: { part: string; units: number } | null }

/** A station of the map. `cut` = work not begun (it waits for no station before it, so it has no days); `with` = written
 *  on another station's paper; `clear` = nothing waits; `few` = work waits and its papers are too few to say how long. */
export interface MapStop {
  station: Station; name: string; state: "days" | "few" | "clear" | "cut" | "with";
  days: number | null; length: QueueLength | null;
  /** "95 top covers", and how sure the days are. */ what: string; sure: string;
  /** The component its days are of, as Orders finds it. */ find: string;
}
export interface MapLine { line: ProductLine; stops: MapStop[] }

const NAME: Record<Station, string> = { ...STATION_LABEL, Cut: "Cutting" };
const units = (n: number, part: string) => `${formatFigure(n)} ${plural(part, n)}`;
const onDays = (q: Pick<StationQueue, "paperDays" | "ofDays">) => `${q.paperDays} of ${q.ofDays} days`;

function stopOf(load: StationLoad, queue: StationQueue | undefined, name: string): MapStop {
  const base = { station: queue?.station ?? load.station, name, days: null, length: null, find: queue?.find ?? "", what: queue ? units(queue.units, queue.component) : load.top ? units(load.top.units, load.top.part) : "" };
  if (load.station === "Cut") return load.ready > 0 ? { ...base, state: "cut", sure: "still to cut" } : { ...base, state: "clear", what: "", sure: "all cut" };
  if (load.ready <= 0 && !queue) return { ...base, state: "clear", what: "", sure: "nothing waits" };
  if (!queue || queue.days === null) return { ...base, state: "few", sure: queue ? `too few papers, ${onDays(queue)}` : "no papers to say how long" };
  return { ...base, state: "days", days: queue.days, length: queueLength(queue.days), sure: howSure(queue.paperDays) === "sure" ? `papers on ${onDays(queue)}` : `roughly, papers on ${onDays(queue)}` };
}

/** Each line's stations with work of their own, in the order of the work. A transformer's bending is written on the cutting
 *  paper and stands on the map saying so; its blasting and painting are one station, as their days are. */
export function factoryMap(lines: readonly { line: ProductLine; loads: readonly StationLoad[] }[], queues: readonly StationQueue[]): MapLine[] {
  return lines.filter((l) => l.loads.length > 0).map(({ line, loads }) => {
    const blast = loads.find((l) => l.station === "ShotBlast");
    return { line, stops: loads.flatMap((l): MapStop[] => {
      if (l === blast && loads.some((x) => x.station === "Painting")) return [];
      const joined = l.station === "Painting" && blast ? { station: l.station, ready: l.ready + blast.ready, top: blast.ready > l.ready ? blast.top : l.top } : l;
      const at = stopOf(joined, queues.find((q) => q.line === line && (q.station === l.station || (l.station === "Painting" && q.station === "ShotBlast"))), joined === l ? NAME[l.station] : "Blasting, painting");
      const bend: MapStop[] = line === "TR" && l.station === "Cut" && !loads.some((x) => x.station === "Bending") ? [{ station: "Cut", name: "Bending", state: "with", days: null, length: null, what: "", sure: "written with cutting", find: "" }] : [];
      return [at, ...bend];
    }) };
  });
}

/** Where the work piles up, as the map's heading: the stations over the limit, the one on most lines first. */
export function mapTitle(map: readonly MapLine[]): string {
  const all = map.flatMap((m) => m.stops.map((s) => ({ line: m.line, s }))), known = all.filter((x) => x.s.days !== null);
  if (!known.length) return all.some((x) => x.s.state === "few") ? "Too few papers to say where work piles up" : "Nothing waits between the stations";
  const by = new Map<string, typeof known>();
  for (const x of known) if (x.s.length === "long") { const k = x.s.station === "ShotBlast" ? "Painting" : x.s.station; by.set(k, [...(by.get(k) ?? []), x]); }
  const longest = (xs: typeof known) => Math.max(...xs.map((x) => x.s.days!));
  const piles = [...by].sort((a, b) => b[1].length - a[1].length || longest(b[1]) - longest(a[1]));
  if (!piles.length) return `No station has more than ${QUEUE_LIMITS.long} days of work waiting`;
  const word = (k: string) => NAME[k as Station].toLowerCase(), upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (piles.length === 1) return `${upper(word(piles[0][0]))} is where work piles up${piles[0][1].length === 1 && map.length > 1 ? `, on the ${LINE_NAME[piles[0][1][0].line].replace(/^[TM]/, (c) => c.toLowerCase())}` : ""}`;
  return `${upper(word(piles[0][0]))} and ${word(piles[1][0])} are where work piles up`;
}

/** A pile's plates: one for about four days, at least one where work waits. The tallest stops at `most`: its days are
 *  written under it. */
export const DAYS_A_PLATE = 4;
export const platesOf = (days: number | null, most = 14): number => (days === null || days <= 0 ? 0 : Math.min(most, Math.max(1, Math.round(days / DAYS_A_PLATE))));
