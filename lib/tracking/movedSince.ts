// What moved on the orders since a person last looked (ADR 0145, #1349): the units each component had through each stage
// then, beside what it has now, off the stored facts of the newest recorded day. No figure of its own. Pure.
import { componentName } from "@/lib/domain/componentName";
import { formatFigure } from "@/lib/domain/format";

export interface StageRow { mo: string; component: string; /** '' = through every stage of its own. */ stage: string; done: number }
/** An order's components: the units done by stage, or null when the component is through all of its own. */
export type Seen = Record<string, Record<string, Record<string, number> | null>>;
/** What an account keeps: the state it is shown the difference from, and the one it saw last. */
export interface SeenKept { from: Seen; fromAt: string; last: Seen; lastAt: string }
/** One component of an order that moved, in words: what it was, and what it is. */
export interface Move { part: string; was: string; now: string; /** Units went back: a paper was corrected. */ back: boolean }

const DONE: Record<string, string> = { Cutting: "cut", Pressing: "pressed", Bending: "bent", Welding: "welded", "Shot Blasting": "blasted", Painting: "painted", Delivery: "delivered" };
const ALONG = Object.keys(DONE);
/** Away this long = the next look is a new visit, and shows what moved since the one before it. */
export const AWAY_MS = 60 * 60_000;
const sentence = (name: string) => name.slice(0, 1) + name.slice(1).toLowerCase();
export const moKey = (mo: string) => mo.trim().toUpperCase();

/** The orders as they stand, to be kept: a stage with nothing done is left out. */
export function seenOf(rows: readonly StageRow[]): Seen {
  const out: Seen = {};
  for (const r of rows) {
    const order = (out[moKey(r.mo)] ??= {});
    if (!r.stage) order[r.component] ??= null;
    else { const at = (order[r.component] ??= {}); if (r.done) at[r.stage] = (at[r.stage] ?? 0) + r.done; }
  }
  return out;
}

/** What an account keeps after this look: a new visit is shown the difference from what the last one saw. */
export function keptAfter(kept: SeenKept | null, now: Seen, at: Date, seenNow: boolean): SeenKept {
  const stamp = at.toISOString();
  if (!kept || seenNow) return { from: now, fromAt: stamp, last: now, lastAt: stamp };
  const away = at.getTime() - new Date(kept.lastAt).getTime() > AWAY_MS;
  return { ...(away ? { from: kept.last, fromAt: kept.lastAt } : { from: kept.from, fromAt: kept.fromAt }), last: now, lastAt: stamp };
}

/** The orders that moved and how: a component each, at the furthest of its stages that changed. An order not there
 *  before is new, not moved. */
export function movesOf(from: Seen, now: Seen): Record<string, Move[]> {
  const out: Record<string, Move[]> = {};
  for (const [mo, parts] of Object.entries(now)) {
    const was = from[mo];
    if (!was) continue;
    const moves = Object.entries(parts).flatMap(([component, at]): Move[] => {
      const old = was[component], part = sentence(componentName(component));
      if (old === undefined || (!old && !at)) return [];
      if (!at) return [{ part, was: "", now: "finished", back: false }];
      if (!old) return [{ part, was: "finished", now: "open again", back: true }];
      const stage = [...ALONG].reverse().find((s) => (old[s] ?? 0) !== (at[s] ?? 0));
      if (!stage) return [];
      const a = old[stage] ?? 0, b = at[stage] ?? 0;
      return [{ part, was: formatFigure(a), now: `${formatFigure(b)} ${DONE[stage]}`, back: b < a }];
    });
    if (moves.length) out[mo] = moves;
  }
  return out;
}

/** What an account kept, or null where it kept nothing that can be read. */
export function seenKept(text: string | undefined): SeenKept | null {
  try {
    const v = JSON.parse(text ?? "") as Partial<SeenKept> | null;
    return v && v.from && v.last && !Number.isNaN(Date.parse(v.fromAt ?? "")) && !Number.isNaN(Date.parse(v.lastAt ?? "")) ? (v as SeenKept) : null;
  } catch { return null; }
}
