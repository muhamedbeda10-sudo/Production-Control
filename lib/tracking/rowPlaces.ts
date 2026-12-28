// Where a recorded row's pieces went (R021, docs/system.md): on orders, waiting for another part of their unit, outside
// the orders, a step inside welding or blasting, counted already by another paper or a floor count, or on nothing. The engine's own verdict of the row (its placements and
// its Placed words), read and never worked out again. Pure.
import type { LogCheck } from "./engine/result";
import type { LogEntry } from "./recordingLog";
import { COMPARED } from "@/lib/domain/rules/cuttingPrograms";

export const WENT_LABEL = { orders: "On orders", waiting: "Waiting for another part", outside: "Outside the orders", nothing: "On nothing", step: "A step inside welding or blasting", already: "Counted already" } as const;
export type Went = keyof typeof WENT_LABEL;
/** A row's pieces by where they went; `at` = the place that names the row (the one that asks for something first). */
export interface RowWent extends Record<Went, number> { at: Went }
const NONE: Record<Went, number> = { orders: 0, waiting: 0, outside: 0, nothing: 0, step: 0, already: 0 };

const STEP = /^(weld step|shot blasting)\b/;
/** TX bending is counted by its cutting paper (D148); a paper up to a floor count's day stands in that count (ADR 0055). */
const ALREADY = /^(TX bending = cutting|in the count of )/;
/** A model no order on the plans asks for yet (ADR 0139): all of the row's pieces stand outside the orders. */
const NO_ORDER = /^no order for its model yet/;
const LEFT_OVER = /(?:^|· )([\d,]+)(?: units)?(?: \([^)]*\))? not placed/;

/** The verdict on a production row of so many pieces. A row partly on orders is parted in the units the engine placed. */
export function wentOf(check: Pick<LogCheck, "check" | "placed" | "placements"> | undefined, pieces: number): RowWent {
  const all = (at: Went): RowWent => ({ ...NONE, [at]: pieces, at });
  const placed = check?.placed.trim() ?? "";
  if (check?.check === COMPARED) return all("already"); // its project counts by its cutting programs (ADR 0150)
  if (!check || !check.check.startsWith("✓")) return all("nothing");
  if (STEP.test(placed)) return all("step");
  if (ALREADY.test(placed)) return all("already");
  if (NO_ORDER.test(placed)) return all("outside");
  const on = check.placements.reduce((n, p) => n + (p.units ?? 0), 0), over = Number(LEFT_OVER.exec(placed)?.[1].replace(/,/g, "") ?? 0);
  if (over > 0) {
    if (on <= 0) return all("outside");
    const outside = Math.round((pieces * over) / (on + over));
    return { ...NONE, orders: pieces - outside, outside, at: "outside" };
  }
  if (on > 0) return all("orders");
  return all(/unit not complete yet/.test(placed) ? "waiting" : "nothing");
}

/** A whole number parted by weights, each part whole and the parts adding up to it (the largest rests take what is over). */
export function partedBy(total: number, weights: readonly number[]): number[] {
  const all = weights.reduce((n, w) => n + w, 0);
  if (!weights.length) return [];
  if (all <= 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const raw = weights.map((w) => (total * w) / all), out = raw.map(Math.floor);
  const rest = raw.map((x, i) => ({ i, r: x - out[i] })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0, left = Math.round(total - out.reduce((n, x) => n + x, 0)); k < left; k++) out[rest[k % rest.length].i] += 1;
  return out;
}

/** Extra work stands outside the orders whole. */
export const extraWent = (pieces: number): RowWent => ({ ...NONE, outside: pieces, at: "outside" });

/** The pieces of several rows by where they went. */
export function sumWent(rows: readonly Pick<LogEntry, "went" | "voided">[]): Record<Went, number> {
  const out = { ...NONE };
  for (const r of rows) if (r.went && !r.voided) for (const k of Object.keys(out) as Went[]) out[k] += r.went[k];
  return out;
}

/** What stands outside the plan, by the button it is found under (R016 to R019: never one sum, the units differ). */
export const OUTSIDE = ["beyond", "rework", "repair", "scrap", "parts", "other"] as const;
export type Outside = (typeof OUTSIDE)[number];
export const OUTSIDE_LABEL: Record<Outside, string> = { beyond: "Over the orders", rework: "Rework", repair: "Repair", scrap: "Scrap", parts: "Extra parts", other: "Other work" };
export function outsideOf(e: Pick<LogEntry, "extra" | "went" | "voided">): Outside | null {
  if (e.voided) return null;
  if (e.extra === undefined) return e.went && e.went.outside > 0 ? "beyond" : null;
  return e.extra === "Repair" ? "repair" : e.extra === "Recut" || e.extra === "Repaint" || e.extra === "Rework" ? "rework" : e.extra === "Scrap" ? "scrap" : e.extra === "Extra part" ? "parts" : "other";
}
