// A trace counts SETS, not pieces: an order's transformer is through a stage
// once every component it needs is — the least of them, the outsourced ones
// counting as covered.

/** The stages a trace follows a component through, in pipeline order. */
export const TRACE_STAGES = ["Cut", "Welding", "ShotBlast", "Painting", "Delivered"] as const;
export type TraceStage = (typeof TRACE_STAGES)[number];

/** How many of one order's sets are through a stage: the least done (plus
 *  outsourced) among the components it needs, never above the order's
 *  quantity; none when it needs no component. */
export function setsThrough(required: number, parts: readonly { done: number; osp: number }[]): number {
  if (parts.length === 0) return 0;
  return Math.min(required, Math.max(0, Math.min(...parts.map((p) => p.done + p.osp))));
}
