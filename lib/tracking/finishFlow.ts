// The one expected finish of an order (R035, ADR 0148): the open work walked through its stations day by day. Each working
// day a station makes its pace of a component, the orders being worked on first; what it finishes can go on at the next
// station the day after. No figure of the engine, and no due day, is changed here. Pure.

/** An order counts as being worked on while one of its papers is on its line's last recorded days, this many. */
export const WORKED_DAYS = 3;
/** The days ahead a component's finished units are kept for: any week that is running, whole. */
export const DAYS_KEPT = 12;

/** How near an order is to the floor: worked on now, begun, not begun. */
export type Standing = 0 | 1 | 2;
/** An open component: its stations in order, each with what it has made of `plan` and its pace a day. */
export interface FlowItem { key: string; standing: Standing; /** Its order's place in the plan. */ rank: number; plan: number; stations: { stage: string; done: number; perDay: number }[] }
export interface FlowEnd {
  /** Working days until its last unit is through its last station. */ days: number;
  /** The station its last unit reached last after waiting for its turn: the one that sets the day. */ at: string;
  /** Units through its last station after each of the first DAYS_KEPT working days. */ made: number[];
}

const DUST = 1e-6;
/** A walk stops here, about five years out: a pace so small says nothing nearer. */
const FAR = 1500;
const leftOf = (x: FlowItem) => x.stations.reduce((n, s) => n + Math.max(0, x.plan - s.done), 0);
/** The order of the work: what is being worked on, then what has begun, then the rest; in each what has the least left. */
export const byTurn = (a: FlowItem, b: FlowItem): number => a.standing - b.standing || leftOf(a) - leftOf(b) || a.rank - b.rank || a.key.localeCompare(b.key);

/** When each of a line's components of one kind is finished. Every station of an item has a pace above nothing; one that
 *  has none is not handed in. */
export function walk(items: readonly FlowItem[]): Map<string, FlowEnd> {
  const out = new Map<string, FlowEnd>(), stages = [...new Set(items.flatMap((x) => x.stations.map((s) => s.stage)))];
  let open = [...items].sort(byTurn).map((x) => ({ x, done: x.stations.map((s) => Math.min(s.done, x.plan)), at: "", made: [] as number[] }));
  for (let day = 1; open.length; day++) {
    // what stood ready in the morning: a unit moves on one station a day
    const ready = new Map(open.map((o) => [o, o.done.map((_, i) => (i ? o.done[i - 1] : o.x.plan))]));
    for (const stage of stages) {
      let room = Infinity;
      for (const o of open) {
        const i = o.x.stations.findIndex((s) => s.stage === stage);
        if (i < 0) continue;
        room = Math.min(room, o.x.stations[i].perDay);
        const waits = Math.max(0, ready.get(o)![i] - o.done[i]), got = Math.min(room, waits);
        // it waits here for its turn, not for the station before
        if (waits > got + DUST) o.at = stage;
        o.done[i] += got;
        room -= got;
      }
    }
    for (const o of open) if (day <= DAYS_KEPT) o.made.push(o.done[o.done.length - 1]);
    for (const o of open) if (day === FAR || o.done[o.done.length - 1] >= o.x.plan - DUST) {
      const last = o.x.stations.findLast((s) => s.done < o.x.plan)?.stage ?? "";
      out.set(o.x.key, { days: day, at: o.at || last, made: [...o.made, ...Array<number>(DAYS_KEPT - o.made.length).fill(o.x.plan)] });
    }
    open = open.filter((o) => !out.has(o.x.key));
  }
  return out;
}
