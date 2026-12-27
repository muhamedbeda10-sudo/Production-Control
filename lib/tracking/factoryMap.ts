// The map of the factory (#1346; R023, docs/system.md): each line's stations in the order of the work, how many working days
// of work wait at each, of which component, and how sure that is. What waits is Orders' own count and the days are the
// flow's (`bottlenecks`, componentFlow.ts), so a station says the same here, in Orders and in its panel; the limits stand in
// lib/domain/rules/queues.ts. Pure.
import { sameComponent } from "@/lib/domain/componentName";
import { formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { howSure, queueLength, QUEUE_LIMITS, type QueueLength } from "@/lib/domain/rules/queues";
import { STATION_LABEL, type Station } from "@/lib/domain/stationList";
import { plural } from "./orderNeeds";

/** A queue of the flow: a component before a stage. */
export interface QueueStep { line: ProductLine; component: string; stage: string; daysToClear: number | null; /** The recorded days it made the component on, of the `ofDays` of the pace. */ paperDays: number; ofDays: number }
/** What Orders by station has at a station: the pieces it can take now, by component, the most first. */
export interface StationLoad { station: Station; ready: number; parts: { part: string; units: number }[] }

/** The stage the stored facts keep a station's queue under: a transformer's blasting goes with its painting, and a pressed
 *  part's press with its bending. */
const STAGE_OF: Partial<Record<Station, string>> = { Pressing: "Bending", Bending: "Bending", Welding: "Welding", ShotBlast: "Painting", Painting: "Painting", Delivered: "Delivery" };
/** A component's queue at a station of its line. */
export const queueAt = <Q extends QueueStep>(steps: readonly Q[], line: ProductLine, station: Station, part: string): Q | undefined =>
  // a core frame ends its papers at welding: the facts' one queue after it holds those still to blast too, no station's own
  line === "TR" && station === "Delivered" && sameComponent("Core", part) ? undefined : steps.find((q) => q.line === line && q.stage === STAGE_OF[station] && sameComponent(q.component, part));
/** What a station's days cover where that is more than the station. */
export const daysCover = (line: ProductLine, station: Station): string =>
  line === "TR" && (station === "ShotBlast" || station === "Painting") ? "blasting and painting together" : station === "Pressing" ? "pressing and bending together" : line === "MB" && station === "Bending" ? "a pressed part's with its pressing" : "";

/** A station of the map. `cut` = work not begun (it waits for no station before it, so it has no days); `with` = written
 *  on another station's paper; `clear` = nothing waits; `few` = work waits and its papers are too few to say how long. */
export interface MapStop {
  station: Station; name: string; state: "days" | "few" | "clear" | "cut" | "with";
  days: number | null; length: QueueLength | null; paperDays: number | null; ofDays: number | null;
  /** The component its days are of (the most units where none has days), as Orders names it, and its units there. */ part: string; units: number;
  /** All that waits there, and how many other components wait and have no days (too few papers, or no queue in the facts). */ ready: number; unknown: number;
  /** "95 top covers", and how sure the days are. */ what: string; sure: string;
}
export interface MapLine { line: ProductLine; stops: MapStop[] }

const NAME: Record<Station, string> = { ...STATION_LABEL, Cut: "Cutting" };
const units = (n: number, part: string) => `${formatFigure(n)} ${plural(part, n)}`;
const sum = (loads: readonly StationLoad[]) => loads.reduce((n, l) => n + l.ready, 0);

function stopOf(line: ProductLine, name: string, loads: readonly StationLoad[], steps: readonly QueueStep[]): MapStop {
  const [{ station }] = loads, ready = sum(loads);
  const none: MapStop = { station, name, state: "clear", days: null, length: null, paperDays: null, ofDays: null, part: "", units: 0, ready, unknown: 0, what: "", sure: station === "Cut" ? "all cut" : "nothing waits" };
  // each component at the station it mostly waits at, with its queue where the days are this station's to give
  const by = new Map<string, { part: string; units: number; at: Station; most: number }>();
  for (const l of loads) for (const p of l.parts) {
    const was = by.get(p.part) ?? { part: p.part, units: 0, at: l.station, most: 0 };
    by.set(p.part, { part: p.part, units: was.units + p.units, ...(p.units > was.most ? { at: l.station, most: p.units } : { at: was.at, most: was.most }) });
  }
  const parts = [...by.values()].map((p) => ({ ...p, q: queueAt(steps, line, p.at, p.part) })).sort((a, b) => (b.q?.daysToClear ?? -1) - (a.q?.daysToClear ?? -1) || b.units - a.units), first = parts[0];
  if (ready <= 0 || !first) return none;
  if (station === "Cut") return { ...none, state: "cut", part: first.part, units: first.units, what: parts.length > 1 ? `${formatFigure(ready)} components` : units(first.units, first.part), sure: `still to cut${parts.length > 1 ? `, ${units(first.units, first.part)} the most` : ""}` };
  const days = first.q?.daysToClear ?? null, base = { ...none, station: first.at, part: first.part, units: first.units, what: units(first.units, first.part), paperDays: first.q?.paperDays ?? null, ofDays: first.q?.ofDays ?? null };
  const papers = first.q ? `${first.q.paperDays} of ${first.q.ofDays} days` : "";
  if (days === null) return { ...base, state: "few", unknown: parts.length - 1, sure: papers ? `too few papers, ${papers}` : "its days are not worked out" };
  return { ...base, state: "days", days, length: queueLength(days), unknown: parts.filter((p) => p.q?.daysToClear == null).length, sure: `${howSure(first.q!.paperDays) === "sure" ? "" : "roughly, "}papers on ${papers}` };
}

/** Each line's stations with work of their own, in the order of the work: a station is as slow as its slowest component. A
 *  transformer's bending is written on the cutting paper and stands on the map saying so; its blasting and painting are one
 *  station, as their days are. A pressed part's days are pressing's while most of it waits there. */
export function factoryMap(lines: readonly { line: ProductLine; loads: readonly StationLoad[] }[], steps: readonly QueueStep[]): MapLine[] {
  return lines.filter((l) => l.loads.length > 0).map(({ line, loads }) => {
    const blast = loads.find((l) => l.station === "ShotBlast"), painted = loads.some((l) => l.station === "Painting");
    // a part waiting at the press and at bending has one queue in the facts: it is given where most of it waits
    const unitsAt = (station: Station, part: string) => loads.find((l) => l.station === station)?.parts.find((p) => p.part === part)?.units ?? 0;
    const own = (station: Station) => steps.filter((q) => {
      if (station !== "Pressing" && station !== "Bending") return true;
      const part = loads.flatMap((l) => l.parts).find((p) => sameComponent(p.part, q.component))?.part ?? "";
      return q.stage !== "Bending" || (unitsAt("Pressing", part) > unitsAt("Bending", part)) === (station === "Pressing");
    });
    return { line, stops: loads.flatMap((l): MapStop[] => {
      if (l === blast && painted) return [];
      const stop = l.station === "Painting" && blast ? stopOf(line, "Blasting, painting", [l, blast], steps) : stopOf(line, NAME[l.station], [l], own(l.station));
      if (line !== "TR" || l.station !== "Cut" || loads.some((x) => x.station === "Bending")) return [stop];
      return [stop, { ...stopOf(line, "Bending", [{ station: "Cut", ready: 0, parts: [] }], []), state: "with", sure: "written with cutting" }];
    }) };
  });
}

/** Where the work piles up, as the map's heading: the stations over the limit, the one on most lines first. */
export function mapTitle(map: readonly MapLine[]): string {
  const all = map.flatMap((m) => m.stops.map((s) => ({ line: m.line, s }))), known = all.filter((x) => x.s.days !== null), few = all.filter((x) => x.s.state === "few" || (x.s.state === "days" && x.s.unknown > 0)).length;
  if (!known.length) return few ? "Too few papers to say where work piles up" : "Nothing waits between the stations";
  const by = new Map<string, typeof known>();
  for (const x of known) if (x.s.length === "long") { const k = x.s.station === "ShotBlast" ? "Painting" : x.s.station; by.set(k, [...(by.get(k) ?? []), x]); }
  const longest = (xs: typeof known) => Math.max(...xs.map((x) => x.s.days!));
  const piles = [...by].sort((a, b) => b[1].length - a[1].length || longest(b[1]) - longest(a[1]));
  if (!piles.length) return few ? `No station is known to have more than ${QUEUE_LIMITS.long} days of work, and ${few} ${few === 1 ? "holds" : "hold"} parts whose days are not known` : `No station has more than ${QUEUE_LIMITS.long} days of work waiting`;
  const word = (k: string) => NAME[k as Station].toLowerCase(), upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), [[first, on], second] = piles;
  if (second) return `${upper(word(first))} and ${word(second[0])} are where work piles up`;
  return `${upper(word(first))} is where work piles up${on.length === 1 && map.length > 1 ? `, on the ${LINE_NAME[on[0].line].replace(/^[TM]/, (c) => c.toLowerCase())}` : ""}`;
}

/** A pile's plates: one for about four days, at least one where work waits. The tallest stops at `most`: its days are
 *  written under it. */
export const DAYS_A_PLATE = 4;
export const platesOf = (days: number | null, most = 14): number => (days === null || days <= 0 ? 0 : Math.min(most, Math.max(1, Math.round(days / DAYS_A_PLATE))));
