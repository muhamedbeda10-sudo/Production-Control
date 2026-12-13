import { ITEMS, isPaintExempt, type Item } from "@/lib/domain/constants";
import { lvStageOf, type LvStage, type LvState } from "@/lib/domain/lv";
import type { MbPart, MbPartState } from "@/lib/domain/meterBox";

// How the Plan Tracker reads a row at a glance. Display only: the figures are
// the tracker's own; this only says which cell to draw the eye to.

export type MakeStage = "Cut" | "Welding" | "ShotBlast" | "Finish";

export interface ItemProgress {
  eligible: boolean;
  excluded: boolean;
  osp: number;
  cut: number;
  weld: number;
  paint: number;
  shp: number;
}

/**
 * The row's bottleneck: of the components the order still owes, the one
 * furthest from finished (lowest share through its last making stage —
 * painting, or shot blast for the core), at the first stage it has not
 * cleared — shot blast is a stage of its own before a part is painted. Ties go to the earlier stage, then to the tracker's item order.
 * Null when every needed component is made (delivery is the customer's pace,
 * not a bottleneck of the shop), and when nothing has started at all — an
 * order not begun is waiting as a whole, not held back by one cell.
 */
export function rowBottleneck(required: number, items: Record<Item, ItemProgress>): { item: Item; stage: MakeStage } | null {
  let best: { item: Item; stage: MakeStage; share: number; stageIdx: number } | null = null;
  for (const it of ITEMS) {
    const c = items[it];
    if (!c || !c.eligible || c.excluded) continue;
    const target = Math.max(0, required - c.osp);
    if (target <= 0) continue;
    const finish = isPaintExempt(it) ? c.shp : c.paint;
    // the core's shot blast IS its finish; the others are blasted, then painted
    const stages: [MakeStage, number][] = [["Cut", c.cut], ["Welding", c.weld], ...(isPaintExempt(it) ? [] : [["ShotBlast", c.shp] as [MakeStage, number]]), ["Finish", finish]];
    const stageIdx = stages.findIndex(([, v]) => v < target);
    if (stageIdx < 0) continue;
    const share = Math.min(1, finish / target);
    if (!best || share < best.share || (share === best.share && stageIdx < best.stageIdx)) {
      best = { item: it, stage: stages[stageIdx][0], share, stageIdx };
    }
  }
  if (!best) return null;
  const started = ITEMS.some((it) => {
    const c = items[it];
    return !!c && c.eligible && !c.excluded && (c.cut > 0 || c.weld > 0 || c.paint > 0 || c.shp > 0);
  });
  return started ? { item: best.item, stage: best.stage } : null;
}

/** A component's progress through its last making stage, 0–1; null when the
 *  order does not need it (or needs none of it). */
export function itemFinishShare(required: number, it: Item, c: ItemProgress): number | null {
  if (!c.eligible || c.excluded) return null;
  const target = Math.max(0, required - c.osp);
  if (target <= 0) return null;
  return Math.min(1, (isPaintExempt(it) ? c.shp : c.paint) / target);
}

/** The LV stages a panel is made through — delivery is the customer's pace. */
const LV_MAKE = [["Punching", "punch"], ["Bending", "bend"], ["Painting", "paint"]] as const;
export type LvMakeStage = (typeof LV_MAKE)[number][0];

/**
 * An LV panel order's bottleneck: the first making stage that has not
 * cleared what the order needs — the same reading as a transformer
 * component's. Null when every panel is painted, and when nothing has been
 * punched yet (an order not begun is waiting as a whole).
 */
export function lvBottleneck(s: { required: number; punch: number; bend: number; paint: number }): LvMakeStage | null {
  if (s.required <= 0) return null;
  if (!LV_MAKE.some(([, f]) => s[f] > 0)) return null;
  const at = LV_MAKE.find(([, f]) => s[f] < s.required);
  return at ? at[0] : null;
}

/** A column of a part's group on the LV / MB Plan Tracker: the part's own steps, Press only on a part pressed after its
 *  punch, Weld only where the plan counts it (#619). */
export type LvPartCol = "Punching" | "Pressing" | "Bending" | "Welding" | "Painting";
export interface LvPartGroup { part: MbPart; cols: LvPartCol[] }

/** The parts in the order the sheet's MB and LV plans put them (BODY, M.D., IN.D.T, IN.D.B, BOTT, HNG COV, Glass,
 *  Aluminum; ENCLOSURE, SKID BASE). */
const PART_ORDER: readonly MbPart[] = ["BOX", "DOOR", "ITD", "IBD", "BTM", "HNG", "GLS", "INS", "CASE", "SKID"];

/** The parts as column groups on top, as the transformers' components (Beda 13-12, #619): each part the rows carry, in
 *  the plan's order, with the stages picked; Press beside Punch where a row presses the part, Weld beside Bend where a
 *  row's plan counts it. */
export function lvPartGroups(rows: readonly { parts: readonly MbPartState[] | null }[], stages: readonly LvStage[]): LvPartGroup[] {
  const seen = new Map<MbPart, { pressed: boolean; welded: boolean }>();
  for (const r of rows) for (const p of r.parts ?? []) {
    const g = seen.get(p.part) ?? { pressed: false, welded: false };
    seen.set(p.part, { pressed: g.pressed || p.state.punched !== undefined, welded: g.welded || p.state.weld !== undefined });
  }
  return [...seen].sort(([a], [b]) => PART_ORDER.indexOf(a) - PART_ORDER.indexOf(b)).map(([part, g]) => ({
    part,
    cols: stages.flatMap((st): LvPartCol[] => (st === "Punching" ? (g.pressed ? ["Punching", "Pressing"] : ["Punching"]) : st === "Bending" ? (g.welded ? ["Bending", "Welding"] : ["Bending"]) : [st])),
  }));
}

/** A part's figure in a column of its group; null where the part has no such step (not pressed, no Weld on its plan). */
export function lvPartValue(s: LvState, col: LvPartCol): number | null {
  if (col === "Punching") return s.punched ?? s.punch;
  if (col === "Pressing") return s.punched === undefined ? null : s.punch;
  if (col === "Welding") return s.weld ?? null;
  return lvStageOf(s, col);
}

/** The one cell holding an order back, as a transformer row's (rowBottleneck): of the parts still owed, the one least
 *  painted, at its first step short of the order (lvBottleneck; its punching split into Punch and Press where the part
 *  is pressed). Ties go to the earlier stage, then to the part on the left. */
export function lvRowBottleneck(parts: readonly MbPartState[]): { part: MbPart; col: LvPartCol } | null {
  let best: { part: MbPart; col: LvPartCol; share: number; at: number } | null = null;
  for (const p of [...parts].sort((a, b) => PART_ORDER.indexOf(a.part) - PART_ORDER.indexOf(b.part))) {
    const stage = lvBottleneck(p.state);
    if (!stage) continue;
    const share = Math.min(1, p.state.paint / p.state.required), at = LV_MAKE.findIndex(([st]) => st === stage);
    if (best && (share > best.share || (share === best.share && at >= best.at))) continue;
    const col: LvPartCol = stage === "Punching" && p.state.punched !== undefined && p.state.punched >= p.state.required ? "Pressing" : stage;
    best = { part: p.part, col, share, at };
  }
  return best && { part: best.part, col: best.col };
}

/** A part's states summed over a BoM's orders (the group row). An order with no Press step counts its punch as pressed,
 *  one with no Weld on its plan owes no welding (its order counted welded): the steps stay against the whole BoM. */
export function lvPartSum(states: readonly LvState[]): LvState {
  const sum = (f: (s: LvState) => number | undefined) => {
    const xs = states.map(f).filter((x): x is number => x !== undefined);
    return xs.length ? xs.reduce((t, x) => t + x, 0) : undefined;
  };
  const has = (f: (s: LvState) => number | undefined) => states.some((s) => f(s) !== undefined);
  const punched = has((s) => s.punched) ? sum((s) => s.punched ?? s.punch) : undefined;
  const weld = has((s) => s.weld) ? sum((s) => s.weld ?? s.required) : undefined;
  return {
    required: sum((s) => s.required) ?? 0, punch: sum((s) => s.punch) ?? 0, bend: sum((s) => s.bend) ?? 0, paint: sum((s) => s.paint) ?? 0, delivered: sum((s) => s.delivered) ?? 0,
    ...(punched !== undefined ? { punched } : {}), ...(weld !== undefined ? { weld } : {}),
  };
}
