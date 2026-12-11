// The Parts window's head figures (#390), from an MO's block as the engine gave it. Pure and loaded by the browser: it
// imports engine types only (tests/guards/architecture.test.ts, engine-run-in-client-bundle).
import type { OrderParts } from "./engine/types";

/** Whole totals of a block for the window's head: parts recorded by Parts # still to make, and the parts holding the next
 *  unit back, over every component and stage. */
export function partsSummary(o: OrderParts): { partLines: number; left: number; missing: number } {
  let partLines = 0, left = 0, missing = 0;
  for (const c of o.components) for (const s of c.stages) for (const p of s.parts) {
    partLines++; left += Math.max(p.left, 0); if (p.missing) missing++;
  }
  return { partLines, left, missing };
}
