// Which departments' papers say what a station made (#1345): the engine's own reading of a row (`rowDept`). Pure.
import { FINS } from "@/lib/domain/deptAsks";
import type { ProductLine } from "@/lib/domain/lines";
import type { Station } from "@/lib/domain/stationList";
import { RECORDED_AS, STATION_STAGE } from "./panelSays";
import { rowDept } from "./paperGrid";

/** The machines that tell cutting's two departments apart in the box shop: a laser, a punch. */
const CUTTERS: Record<ProductLine, readonly string[]> = { TR: [""], LV: ["GF", "Punch"], MB: ["GF", "Punch"] };

/** The attendance departments a station's papers come from; none for delivery, which the MTR says. */
export function papersFrom(line: ProductLine, station: Station, part: string): string[] {
  if (station === "Delivered") return [];
  return (station === "Cut" ? CUTTERS[line] : [""]).map((machine) => rowDept({ stage: RECORDED_AS[STATION_STAGE[station]], machine, part: part === FINS ? "Fins" : part, line }));
}
