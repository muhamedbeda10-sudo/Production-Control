import { formatFigure } from "./format";
import type { How } from "./how";
import type { ProductLine } from "./lines";

/** An order's page figures (#1256), in whole units; the read gives them (app/trace). */
export interface OrderFiguresIn { ordered: number; finished: number; /** null: the line's deliveries are not recorded. */ delivered: number | null; left: number }

/** How each of an order's figures is worked out. */
export function orderHow(line: ProductLine, f: OrderFiguresIn): Record<"ordered" | "finished" | "delivered" | "left", How> {
  const tr = line === "TR";
  return {
    ordered: { counts: "Units on the plan.", source: "Plan files" },
    finished: {
      counts: tr ? "Whole units with every component they need painted. A core frame is not painted: it counts once blasted." : "Whole units painted, each order at its slowest part.",
      rule: tr ? "An order counts as many units as its slowest component has. What is bought outside does not hold it back." : undefined, source: tr ? "Shift papers and the MTR sheet" : "Shift papers",
    },
    delivered: tr
      ? { counts: "Whole units with every component they need on the MTR.", rule: "An order counts as many units as its slowest component has.", source: "MTR sheet" }
      : { counts: "Panels and meter boxes have no MTR, so their deliveries are not recorded." },
    left: { counts: "Units ordered and not finished yet.", lines: [{ label: "Ordered", value: formatFigure(f.ordered) }, { label: "Finished", value: formatFigure(0 - f.finished) }, { label: "Left", value: formatFigure(f.left) }] },
  };
}
