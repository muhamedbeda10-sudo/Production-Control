// The cards at the head of Today (#1343): the late orders by type and by who holds them, and the machine whose last days
// say most. The orders are the board's, the machines are the day's own list; no figure of its own. Pure.
import { CALL_TITLE, type CallTo } from "@/lib/domain/orderCalls";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import type { DayMachine } from "./dayMachines";
import type { PlanRoad } from "./planRoads";
import { STOOD } from "./workRules";

export interface LateRow { line: ProductLine; type: string; left: number; daysLate: number; to: CallTo; reason: boolean }
export interface LateGlance {
  orders: number; units: number; oldest: number; /** With no delay reason written yet. */ noReason: number; lines: { line: ProductLine; orders: number }[];
  /** The types with the most late orders, the rest summed as one. */ types: { label: string; orders: number; rest?: true }[];
  /** Who has most of them, in the Orders page's own words. */ first: { title: string; orders: number; units: number } | null;
}
export interface DayGlance { late: LateGlance; roads: PlanRoad[] }

/** The types named before the rest are summed. */
const TYPES = 6;
const most = <K>(xs: Map<K, number>) => [...xs].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]), "en", { numeric: true }));

export function lateGlance(rows: readonly LateRow[], lines: readonly ProductLine[]): LateGlance {
  const by = <K>(key: (r: LateRow) => K) => { const n = new Map<K, number>(); for (const r of rows) n.set(key(r), (n.get(key(r)) ?? 0) + 1); return n; };
  const named = most(by((r) => (r.line === "TR" ? r.type : `${LINE_NAME[r.line]}, ${r.type}`))), more = named.slice(TYPES), rest = more.reduce((n, [, x]) => n + x, 0), to = most(by((r) => r.to))[0];
  // one type left over is named, not summed
  const shown = more.length === 1 ? named : named.slice(0, TYPES);
  return {
    orders: rows.length, units: rows.reduce((n, r) => n + r.left, 0), oldest: Math.max(0, ...rows.map((r) => r.daysLate)), noReason: rows.filter((r) => !r.reason).length,
    lines: lines.map((line) => ({ line, orders: rows.filter((r) => r.line === line).length })).filter((l) => l.orders > 0),
    types: [...shown.map(([label, orders]) => ({ label, orders })), ...(more.length > 1 ? [{ label: "Other types", orders: rest, rest: true as const }] : [])],
    first: to ? { title: CALL_TITLE[to[0]], orders: to[1], units: rows.reduce((n, r) => n + (r.to === to[0] ? r.left : 0), 0) } : null,
  };
}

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
