// The Parts window of an MO (#390): its components, stages and parts to date, as the engine's Details tab lists them
// (`orderPartsOf`, beside the run's result). Pure: picks an MO's blocks of one product line; the figures are the engine's.
import type { OrderParts } from "./engine/types";
import type { ProductLine } from "@/lib/domain/lines";

/** The engine plan (tab) a product line's orders sit on. */
const TAB_OF: Record<ProductLine, OrderParts["line"]> = { TR: "TX", LV: "LV", MB: "MB" };

const moKey = (mo: string) => mo.trim().toUpperCase();

/** The blocks of an MO on a line's plan (an MO planned on two months has a block per plan row), oldest month first as
 *  the engine lists them; none when the MO is not on that line's plan. */
export function partsOfMo(all: Readonly<Record<string, OrderParts>>, line: ProductLine, mo: string): OrderParts[] {
  const want = moKey(mo), tab = TAB_OF[line];
  return want ? Object.values(all).filter((o) => o.line === tab && moKey(o.mo) === want) : [];
}

/** Whole totals of a block for the window's head: parts recorded by Parts # still to make, and the parts holding the next
 *  unit back, over every component and stage. */
export function partsSummary(o: OrderParts): { partLines: number; left: number; missing: number } {
  let partLines = 0, left = 0, missing = 0;
  for (const c of o.components) for (const s of c.stages) for (const p of s.parts) {
    partLines++; left += Math.max(p.left, 0); if (p.missing) missing++;
  }
  return { partLines, left, missing };
}
