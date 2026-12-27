// The small rules more than one page reads: what a plan needs against its pace (R016), when a machine stood long (R018),
// the pieces that wait for a part, and the open orders by type. Each stands here once. Pure.
import type { HeldAt } from "@/lib/domain/orderBoard";
import type { ProductLine } from "@/lib/domain/lines";

/** A machine stood long from this many hours in the last days (R018). */
export const STOOD = { hours: 10, days: 7 } as const;
/** The recorded days a line's pace is the average of (R016). */
export const PACE = 7;

export interface DecidePlan { line: ProductLine; month: string; left: number; /** Working days of the month after the day. */ workDays: number; /** Units the line finished over the recorded days of the pace, any order, and how many days those are. */ pace: { made: number; days: number } | null }
export interface DecidePieces { line: ProductLine; mo: string; /** Its BoM, a panel's or a box's FG. */ bom?: string; part: string; pieces: number }
/** Pieces of a component given to an order that make no whole unit yet, each once, with the stage that has most of them and
 *  the units it has done of its plan. */
export interface DecideWait extends DecidePieces { stage: string; done: number; plan: number }

const sum = <T,>(rows: readonly T[], of: (r: T) => number) => rows.reduce((n, r) => n + of(r), 0);
export const joined = (xs: readonly string[]): string => (xs.length < 2 ? xs[0] ?? "" : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Totals by a key, the largest first. */
export function totals<T>(rows: readonly T[], key: (r: T) => string, of: (r: T) => number): [string, number][] {
  const by = new Map<string, number>();
  for (const r of rows) by.set(key(r), (by.get(key(r)) ?? 0) + of(r));
  return [...by].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "en", { numeric: true }));
}
/** What a month plan needs a working day, against what its line made on its last recorded days; null = it finishes, or
 *  nothing is known of the pace (R016). `gap` = how many times the pace; Infinity when nothing was made or no day is left. */
export function planGap(p: DecidePlan): { needs: number | null; made: number; gap: number } | null {
  if (p.left <= 0 || !p.pace?.days) return null;
  const { made } = p.pace, avg = made / p.pace.days;
  if (p.workDays <= 0) return { needs: null, made, gap: Infinity };
  const needs = p.left / p.workDays;
  return needs > avg ? { needs, made, gap: avg > 0 ? needs / avg : Infinity } : null;
}

/** A component of an order and the pieces of it that make no whole unit yet. A piece cut, then bent, is loose at both
 *  stages and is one piece: each part counts once, at the stage that has most of it. Null = none waits. */
export function looseOf(c: Pick<DecideWait, "line" | "mo" | "bom" | "part"> & { stages: readonly { stage: string; done: number; plan: number; parts: readonly { key: string; done: number; perUnit: number }[] }[] }): DecideWait | null {
  const most = new Map<string, number>(), at = c.stages.map((x) => ({ x, pieces: sum(x.parts, (p) => {
    const loose = Math.max(0, p.done - x.done * p.perUnit);
    most.set(p.key, Math.max(most.get(p.key) ?? 0, loose));
    return loose;
  }) })).sort((a, b) => b.pieces - a.pieces)[0];
  return !at?.pieces ? null : { line: c.line, mo: c.mo, ...(c.bom ? { bom: c.bom } : {}), part: c.part, stage: at.x.stage, done: at.x.done, plan: at.x.plan, pieces: Math.round(sum([...most.values()], (n) => n)) };
}

/** The open orders of one kind on a line: what is planned, made, left and late, and where most of its units stand. */
export interface KindRow { kind: string; orders: number; planned: number; made: number; left: number; late: number; most: { held: HeldAt; units: number } | null }
export type KindOrder = { kind: string; held: HeldAt; required: number; made: number; left: number; late: unknown };
export function kindRows(orders: readonly KindOrder[]): KindRow[] {
  const by = new Map<string, KindOrder[]>();
  for (const o of orders) by.set(o.kind, [...(by.get(o.kind) ?? []), o]);
  return [...by].map(([kind, rows]): KindRow => {
    const at = totals(rows, (o) => o.held, (o) => o.left)[0];
    return { kind, orders: rows.length, planned: sum(rows, (o) => o.required), made: sum(rows, (o) => o.made), left: sum(rows, (o) => o.left), late: rows.filter((o) => o.late).length, most: at ? { held: at[0] as HeldAt, units: at[1] } : null };
  }).sort((a, b) => b.late - a.late || b.left - a.left || a.kind.localeCompare(b.kind, "en", { numeric: true }));
}
