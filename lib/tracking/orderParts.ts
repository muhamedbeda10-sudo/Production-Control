// The Parts window of an MO (#390): its components, stages and parts to date, as the engine's Details tab lists them
// (`orderPartsOf`, beside the run's result). Pure, server side (it reads the engine's MO key): picks an MO's blocks of one
// product line; the figures are the engine's. The window's own sums: `orderPartsSummary.ts` (the browser loads it).
import type { OrderParts } from "./engine/types";
import { moKey } from "./engine/inputs/text";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";

/** The blocks of an MO on a line's plan (an MO planned on two months has a block per plan row), in the plan's order as the
 *  engine lists them; MOs matched as the engine matches them (`moKey`: case and spaces left out); none when the MO is not on that line's plan. */
export function partsOfMo(all: readonly OrderParts[], line: ProductLine, mo: string): OrderParts[] {
  const want = moKey(mo);
  return want ? all.filter((o) => screenLineOf(o.line) === line && moKey(o.mo) === want) : [];
}
