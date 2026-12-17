import { ITEMS, isPaintExempt, type Item } from "@/lib/domain/constants";
import { lvStepOf, type LvStage, type LvState } from "@/lib/domain/lv";
import { byPlanOrder, lvPartSum, type MbPart, type MbPartState } from "@/lib/domain/meterBox";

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

/** The parts as column groups on top, as the transformers' components (Beda 13-12, #619): each part the rows carry, in
 *  the plan's order, with the stages picked; Press beside Punch where a row presses the part, Weld beside Bend where a
 *  row's plan counts it. */
export function lvPartGroups(rows: readonly { parts: readonly MbPartState[] | null }[], stages: readonly LvStage[]): LvPartGroup[] {
  const seen = new Map<MbPart, { pressed: boolean; welded: boolean }>();
  for (const r of rows) for (const p of r.parts ?? []) {
    const g = seen.get(p.part) ?? { pressed: false, welded: false };
    seen.set(p.part, { pressed: g.pressed || p.state.punched !== undefined, welded: g.welded || p.state.weld !== undefined });
  }
  return [...seen].sort(([a], [b]) => byPlanOrder(a, b)).map(([part, g]) => ({
    part,
    cols: stages.flatMap((st): LvPartCol[] => (st === "Punching" ? (g.pressed ? ["Punching", "Pressing"] : ["Punching"]) : st === "Bending" ? (g.welded ? ["Bending", "Welding"] : ["Bending"]) : [st])),
  }));
}

/** A part's figure in a column of its group; null where the part has no such step (not pressed, no Weld on its plan). */
export function lvPartValue(s: LvState, col: LvPartCol): number | null {
  if (col === "Welding") return s.weld ?? null;
  return col === "Pressing" && s.punched === undefined ? null : lvStepOf(s, col);
}

/** The box lines' Plan Tracker stage columns (#1175, Beda 17-12: a row per order, a column per stage, the parts
 *  unfolded under it): every step any order's part has, of the stages picked, in the making order; with no part on any
 *  row, the stages picked (Weld beside Bend where a row's plan counts it). */
export function lvStageCols(rows: readonly { state: LvState; parts: readonly MbPartState[] | null }[], stages: readonly LvStage[]): LvPartCol[] {
  const groups = lvPartGroups(rows, stages);
  const order: LvPartCol[] = ["Punching", "Pressing", "Bending", "Welding", "Painting"];
  if (groups.length) return order.filter((c) => groups.some((g) => g.cols.includes(c)));
  const welded = rows.some((r) => r.state.weld !== undefined);
  return stages.flatMap((st): LvPartCol[] => (st === "Bending" && welded ? ["Bending", "Welding"] : [st]));
}

/** The one cell holding an order back, as a transformer row's (rowBottleneck): of the parts still owed, the one least
 *  painted, at its first step short of the order (lvBottleneck; its punching split into Punch and Press where the part
 *  is pressed). Ties go to the earlier stage, then to the part on the left. */
export function lvRowBottleneck(parts: readonly MbPartState[]): { part: MbPart; col: LvPartCol } | null {
  let best: { part: MbPart; col: LvPartCol; share: number; at: number } | null = null;
  for (const p of [...parts].sort((a, b) => byPlanOrder(a.part, b.part))) {
    const stage = lvBottleneck(p.state);
    if (!stage) continue;
    const share = Math.min(1, p.state.paint / p.state.required), at = LV_MAKE.findIndex(([st]) => st === stage);
    if (best && (share > best.share || (share === best.share && at >= best.at))) continue;
    const col: LvPartCol = stage === "Punching" && p.state.punched !== undefined && p.state.punched >= p.state.required ? "Pressing" : stage;
    best = { part: p.part, col, share, at };
  }
  return best && { part: best.part, col: best.col };
}

/** A column of an LV / MB order's Trace (#1156): the Plan Tracker's steps (Press only where a part is pressed, Weld only
 *  where a plan counts it), then delivery. */
export type LvTraceCol = LvPartCol | "Delivered";
type TraceOrder = { state: LvState; parts: readonly MbPartState[] | null };

/** Trace's columns over the orders traced: the same steps the Plan Tracker shows for them. */
export function lvTraceCols(rows: readonly TraceOrder[]): LvTraceCol[] {
  const states = rows.flatMap((r) => [r.state, ...(r.parts ?? []).map((p) => p.state)]);
  const pressed = states.some((s) => s.punched !== undefined), welded = states.some((s) => s.weld !== undefined);
  return ["Punching", ...(pressed ? ["Pressing" as const] : []), "Bending", ...(welded ? ["Welding" as const] : []), "Painting", "Delivered"];
}

/** An order's (`whole`) or a part's figure in a Trace column; null where it has no such step. A whole box or panel is
 *  through punching once pressed, so its Press is its punch. */
export function lvTraceValue(s: LvState, col: LvTraceCol, whole = false): number | null {
  if (col === "Delivered") return s.delivered;
  if (whole && col === "Pressing") return s.punch;
  return lvPartValue(s, col);
}

/** Trace's Progress (#1156): the orders summed as wholes (each where its slowest part stands, capped at its quantity),
 *  and each part summed over the orders, in the plan's order, so every figure is read where it comes from. */
export function lvTraceProgress(rows: readonly TraceOrder[]): { whole: LvState; parts: { part: MbPart; state: LvState }[] } {
  const cap = (s: LvState): LvState => {
    const c = (v: number) => (s.required > 0 ? Math.min(v, s.required) : v);
    return { ...s, punch: c(s.punch), bend: c(s.bend), paint: c(s.paint), delivered: c(s.delivered), ...(s.weld !== undefined ? { weld: c(s.weld) } : {}), ...(s.punched !== undefined ? { punched: c(s.punched) } : {}) };
  };
  const byPart = new Map<MbPart, LvState[]>();
  for (const r of rows) for (const p of r.parts ?? []) byPart.set(p.part, [...(byPart.get(p.part) ?? []), p.state]);
  return {
    whole: lvPartSum(rows.map((r) => cap(r.state))),
    parts: [...byPart].sort(([a], [b]) => byPlanOrder(a, b)).map(([part, states]) => ({ part, state: lvPartSum(states) })),
  };
}
