// The stops of some days as bars (#1333): a machine a bar, a cause a part of it, the machine that stood longest first.
// The hours are the stops' own, as their table adds them up. Pure.
import { DOWNTIME_REASONS, downtimeLabel } from "@/lib/domain/downtime";
import { formatFigure } from "@/lib/domain/format";

export interface StopRow { machine: string; reason: string | null; hours: number }
export interface StopBars { title: string; machines: string[]; /** The machines under the last bar, when there are too many for one each. */ others: number; causes: { name: string; values: number[] }[] }
const BARS = 8, OTHERS = "Other machines", NOT_WRITTEN = "Cause not written";
const h1 = (h: number) => formatFigure(Math.round(h * 10) / 10), round = (h: number) => Math.round(h * 100) / 100;

/** `causes` = the causes of the whole period, so a cause keeps its colour while the rows are filtered. */
export function stopBars(rows: readonly StopRow[], causes: readonly (string | null)[]): StopBars | null {
  const total = (of: readonly StopRow[]) => of.reduce((s, r) => s + r.hours, 0), by = new Map<string, StopRow[]>();
  for (const r of rows) if (r.hours > 0) by.set(r.machine, [...(by.get(r.machine) ?? []), r]);
  const all = [...by].sort((a, b) => total(b[1]) - total(a[1]) || a[0].localeCompare(b[0]));
  if (all.length < 2) return null;
  const own = all.length > BARS ? all.slice(0, BARS - 1) : all, rest = all.slice(own.length), bars: [string, StopRow[]][] = rest.length ? [...own, [OTHERS, rest.flatMap((x) => x[1])]] : own;
  const codes = [...DOWNTIME_REASONS.map((r) => r.code as string | null), null].filter((c) => causes.some((x) => x === c));
  const [first, of] = all[0], sum = total(of), top = codes.map((c) => ({ c, h: total(of.filter((r) => r.reason === c)) })).sort((a, b) => b.h - a.h)[0];
  const name = (c: string | null) => (c === null ? NOT_WRITTEN : downtimeLabel(c, null));
  return {
    title: top && top.h < sum - 0.001 ? `${first} stood longest: ${h1(top.h)} of its ${h1(sum)} hours are ${name(top.c).toLowerCase()}` : `${first} stood longest: ${h1(sum)} hours, ${name(top?.c ?? null).toLowerCase()}`,
    machines: bars.map(([m]) => m), others: rest.length,
    causes: codes.map((c) => ({ name: name(c), values: bars.map(([, rs]) => round(total(rs.filter((r) => r.reason === c)))) })),
  };
}
