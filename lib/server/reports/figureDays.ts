import "server-only";
import { keyOf } from "@/lib/domain/reports/run";
import type { Row } from "@/lib/domain/reports/template";
import { FACT_SHIFT } from "@/lib/tracking/facts";
import type { SourceId } from "@/lib/domain/reports/sources";
import { PIECE_MOST } from "@/lib/domain/cardPieces";
import { FIGURE_DAYS, foldWent, type FigureDays, type Went } from "@/lib/domain/reports/figureDays";
import { daysAtHand } from "@/lib/server/facts";
import { logError } from "@/lib/server/errorLog";
import { rowsOf, type ReportArgs } from "./view";

// What the card over a department's figure draws (#1343): the same figure on the last recorded days and the orders it
// went on, read from the report's own sources, so it says what the Sources page says. No figure of its own.

const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The most first, as many by name as a card may ask for; the card folds the rest (cardPieces.ts). */
function most(rows: readonly { k: string; to: string; n: number }[]): Record<string, Went[]> {
  const by = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (!r.n) continue;
    const m = by.get(r.k) ?? new Map<string, number>();
    by.set(r.k, m);
    m.set(r.to, (m.get(r.to) ?? 0) + r.n);
  }
  return Object.fromEntries([...by].map(([k, m]) => [k, foldWent([...m].map(([to, q]): Went => ({ to, n: q })).sort((a, b) => b.n - a.n), PIECE_MOST)]));
}

/** An order as the cards name it: its BoM, its number after it. */
const orderOf = (bom: unknown, mo: unknown) => [bom, String(mo ?? "").replace(/^.*\/MO\//, "")].filter(Boolean).join(", ");

const sum = (w: readonly Went[]) => w.reduce((t, x) => t + x.n, 0);

/** Read beside the page, never before it: null when it cannot be read (the cards then show without their drawings). */
export async function figureDays(a: ReportArgs, now = new Date()): Promise<FigureDays | null> {
  try {
    const read = (source: SourceId, x: ReportArgs = a) => rowsOf({ source }, x, now);
    // the day on the page, and of the days before it those whose facts stand ready: a card never starts a run
    const at = a.days.filter((d) => d <= a.day).slice(0, FIGURE_DAYS), ready = new Set(await daysAtHand(at, FACT_SHIFT[a.shift]));
    const days = at.filter((d) => d === a.day || ready.has(d)).reverse(), oneDay = a.from === a.to, over = a.days.filter((d) => d >= a.from && d <= a.to);
    // where a figure went is said of one day; the plan's month narrows the orders, never a department's figure. The
    // pieces' rows are split by shift, so they wait for the shifts' facts too; of a period a week at most is read
    const atHand = new Set(over.length <= FIGURE_DAYS ? await daysAtHand(over, "Day") : []), split = over.length > 0 && over.every((d) => atHand.has(d) && (d === a.day || ready.has(d))), whole = { ...a, month: null };
    const [per, own, stages, pieces, records] = await Promise.all([
      Promise.all(days.map((d) => read("departments", { ...a, day: d, from: d, to: d }))),
      read("departments"), oneDay ? read("moStages", whole) : [], split ? read("deptPieces", whole) : [], oneDay ? read("records", whole) : [],
    ]);
    const made: FigureDays["made"] = {}, share: FigureDays["share"] = {}, pcs: FigureDays["pcs"] = {}, targets: FigureDays["targets"] = {}, held = new Set<string>();
    const size = new Map<string, number>(), units = new Map<string, string[]>(), shot = new Map<string, string>(), loose = new Map<string, number>();
    for (const r of own) {
      const k = keyOf(r, FIGURE);
      // a figure of pieces alone is drawn in pieces on each of its days, and held to no target of whole units
      if (typeof r.units !== "number") { if (typeof r.pieces === "number") pcs[k] = true; }
      else if (oneDay && typeof r.target === "number" && r.counted === r.units) held.add(k);
      size.set(k, pcs[k] ? n(r.pieces) : n(r.units));
      if (r.drill === "shot-units") shot.set(String(r.fig), k);
      else if (r.drill === "units-mos") { const s = keyOf(r, STAGE); units.set(s, [...(units.get(s) ?? []), k]); }
      if (n(r.pieces) > 0) loose.set(k, n(r.pieces));
    }
    const put = (o: Record<string, (number | null)[]>, k: string, i: number, v: unknown) => { (o[k] ??= days.map(() => null))[i] = typeof v === "number" ? v : null; };
    per.forEach((rows, i) => rows.forEach((r) => {
      const k = keyOf(r, FIGURE);
      put(made, k, i, pcs[k] ? r.pieces : r.units);
      if (held.has(k)) put(targets, k, i, r.counted === r.units ? r.target : null);
      put(share, keyOf(r, DEPT), i, r.achieved);
    }));
    // the units go on orders, shot blasting on what its papers name
    const went = most([
      ...stages.flatMap((r: Row) => (units.get(keyOf(r, STAGE)) ?? []).map((k) => ({ k, to: orderOf(r.design, r.mo), n: n(r.today) }))),
      ...records.flatMap((r) => { const k = r.kind === "dept" && !r.partsNo ? shot.get(String(r.fig)) : undefined; return k ? [{ k, to: r.mo ? orderOf(r.fgBom, r.mo) : String(r.fgBom ?? ""), n: n(r.pieces) }] : []; }),
    ]);
    // the pieces are parts, one line a part whatever orders it was made for
    const parts = most(pieces.map((r) => ({ k: keyOf(r, FIGURE), to: String(r.part || r.mo || ""), n: n(r.pieces) })));
    // said only when it adds up to the figure it stands under, and says more than the figure's own name
    const keep = (of: Record<string, Went[]>, whole: ReadonlyMap<string, number>) => { for (const [k, w] of Object.entries(of)) if (Math.abs(sum(w) - (whole.get(k) ?? 0)) > 0.01 || (w.length === 1 && k.endsWith(`|${w[0].to}`))) delete of[k]; };
    keep(went, size); keep(parts, loose);
    return { days, made, share, pcs, targets, went, parts };
  } catch (e) { logError("the days behind a report's figures", e); return null; }
}
const FIGURE = ["line", "dept", "label"], DEPT = ["line", "dept"], STAGE = ["line", "stage", "component"];
