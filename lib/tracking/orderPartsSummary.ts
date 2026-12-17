// The Parts window's head figures (#390), from an MO's block as the engine gave it. Pure and loaded by the browser: it
// imports engine types only (tests/guards/architecture.test.ts, engine-run-in-client-bundle).
import type { OrderParts } from "./engine/types";

/** Whole totals of a block for the window's head: parts recorded by Parts # still to make, and the parts holding the next
 *  unit back, over every component and stage; and the whole units not through their last stage yet, the component
 *  furthest behind (#1156: what a block with no part lines heads with). */
export function partsSummary(o: OrderParts): { partLines: number; left: number; missing: number; unitsLeft: number } {
  let partLines = 0, left = 0, missing = 0, unitsLeft = 0;
  for (const c of o.components) {
    const last = c.stages[c.stages.length - 1];
    if (last) unitsLeft = Math.max(unitsLeft, Math.max(last.left, 0));
    for (const s of c.stages) for (const p of s.parts) { partLines++; left += Math.max(p.left, 0); if (p.missing) missing++; }
  }
  return { partLines, left, missing, unitsLeft };
}

export type PartsState = "done" | "missing" | "started" | "idle";
/** A stage's or a part's state in the window: done when nothing is left, missing when it holds the next unit back, else
 *  started once anything is done. */
export function partsState(x: { left: number; done: number; missing?: boolean }): PartsState {
  return x.left <= 0 ? "done" : x.missing ? "missing" : x.done > 0 ? "started" : "idle";
}
