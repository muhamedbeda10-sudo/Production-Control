// What Today's cards name (#1343, #1462): a late order as the line's card counts it, and the machine whose last days say
// most. The orders are the board's, the machines are the day's own list; no figure of its own. Pure.
import type { ProductLine } from "@/lib/domain/lines";
import type { DayMachine } from "./dayMachines";
import { STOOD } from "./workRules";

export interface LateRow { line: ProductLine; daysLate: number }

/** The machine to look at first: the first of the day's list (little, much, stood, over) with a usual day to stand against,
 *  else the one farthest from its usual. A station is not a machine. */
export function machineToLookAt(all: readonly DayMachine[]): DayMachine | null {
  const known = all.filter((m) => !m.station && m.usual !== null && m.days.slice(-STOOD.days).some((x) => x.pieces !== null));
  return known.find((m) => m.state === "little" || m.state === "much" || m.state === "stood" || m.state === "over") ?? known.filter((m) => m.diff !== null).sort((a, b) => Math.abs(b.diff ?? 0) - Math.abs(a.diff ?? 0))[0] ?? null;
}

/** The machines that stood over the last seven days, the longest first. */
export function standing(all: readonly DayMachine[]): { machines: { machine: string; key: string; hours: number }[]; hours: number } {
  const machines = all.filter((m) => m.stood > 0).map((m) => ({ machine: m.machine, key: m.key, hours: m.stood })).sort((a, b) => b.hours - a.hours);
  return { machines, hours: machines.reduce((n, m) => n + m.hours, 0) };
}
