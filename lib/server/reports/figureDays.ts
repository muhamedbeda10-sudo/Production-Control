import "server-only";
import { keyOf } from "@/lib/domain/reports/run";
import type { Row } from "@/lib/domain/reports/template";
import { FACT_SHIFT } from "@/lib/tracking/facts";
import type { SourceId } from "@/lib/domain/reports/sources";
import { FIGURE_DAYS, WENT_MOST, type FigureDays, type Went } from "@/lib/domain/reports/figureDays";
import { daysAtHand } from "@/lib/server/facts";
import { logError } from "@/lib/server/errorLog";
import { rowsOf, type ReportArgs } from "./view";

// What the card over a department's figure draws (#1343): the same figure on the last recorded days and the orders it
// went on, read from the report's own sources, so it says what the Sources page says. No figure of its own.

const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The most first, the rest as one line. */
function most(rows: readonly { k: string; to: string; n: number }[]): Record<string, Went[]> {
  const by = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.n) continue;
    const m = by.get(r.k) ?? new Map<string, number>();
    by.set(r.k, m);
    m.set(r.to, (m.get(r.to) ?? 0) + r.n);
  }
  return Object.fromEntries([...by].map(([k, m]) => {
    const all = [...m].map(([to, q]): Went => ({ to, n: q })).sort((a, b) => b.n - a.n), rest = all.slice(WENT_MOST);
    return [k, rest.length > 1 ? [...all.slice(0, WENT_MOST), { to: `${rest.length} more`, n: rest.reduce((t, w) => t + w.n, 0) }] : all];
  }));
}

/** Read beside the page, never before it: null when it cannot be read (the cards then show without their drawings). */
export async function figureDays(a: ReportArgs, now = new Date()): Promise<FigureDays | null> {
  try {
    const read = (source: SourceId, x: ReportArgs = a) => rowsOf({ source }, x, now);
    // the day on the page, and of the days before it those whose facts stand ready: a card never starts a run
    const at = a.days.filter((d) => d <= a.day).slice(0, FIGURE_DAYS), ready = new Set(await daysAtHand(at, FACT_SHIFT[a.shift]));
    const days = at.filter((d) => d === a.day || ready.has(d)).reverse();
    const [per, own, stages, pieces, records] = await Promise.all([
      Promise.all(days.map((d) => read("departments", { ...a, day: d, from: d, to: d }))),
      read("departments"), read("moStages"), read("deptPieces"), read("records"),
    ]);
    const made: FigureDays["made"] = {}, share: FigureDays["share"] = {};
    const put = (o: Record<string, (number | null)[]>, k: string, i: number, v: number | null) => { (o[k] ??= days.map(() => null))[i] = v; };
    per.forEach((rows, i) => rows.forEach((r) => {
      put(made, keyOf(r, FIGURE), i, typeof r.units === "number" ? r.units : typeof r.pieces === "number" ? r.pieces : null);
      put(share, keyOf(r, DEPT), i, typeof r.achieved === "number" ? r.achieved : null);
    }));
    // a figure of units goes on orders; one of pieces only, and shot blasting, on what its papers name
    const units = new Map<string, string[]>(), shot = new Map<string, string>(), loose = new Set<string>();
    for (const r of own) {
      const k = keyOf(r, FIGURE);
      if (r.drill === "shot-units") shot.set(String(r.fig), k);
      else if (r.drill === "units-mos") { const at = keyOf(r, STAGE); units.set(at, [...(units.get(at) ?? []), k]); }
      else if (r.drill === "day-pcs") loose.add(k);
    }
    const target = Object.fromEntries(own.flatMap((r) => (typeof r.target === "number" ? [[keyOf(r, FIGURE), r.target]] : [])));
    const went = most([
      ...stages.flatMap((r: Row) => (units.get(keyOf(r, STAGE)) ?? []).map((k) => ({ k, to: String(r.mo ?? ""), n: n(r.today) }))),
      ...pieces.flatMap((r) => { const k = keyOf(r, FIGURE); return loose.has(k) ? [{ k, to: String(r.part || r.mo || ""), n: n(r.pieces) }] : []; }),
      ...records.flatMap((r) => { const k = r.kind === "dept" && !r.partsNo ? shot.get(String(r.fig)) : undefined; return k ? [{ k, to: String(r.mo || r.fgBom || ""), n: n(r.pieces) }] : []; }),
    ]);
    return { days, made, share, target: a.from === a.to ? target : {}, went };
  } catch (e) { logError("the days behind a report's figures", e); return null; }
}
const FIGURE = ["line", "dept", "label"], DEPT = ["line", "dept"], STAGE = ["line", "stage", "component"];
