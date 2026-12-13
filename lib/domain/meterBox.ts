import { MB_PIECES } from "./rules/meterBoxPieces";
import { LV_ITEM, type LvState, type LvStateField } from "./lv";

/** The parts of a meter box, in the plant's own order. */
export const MB_PARTS = ["BOX", "DOOR", "BTM", "ITD", "IBD", "HNG", "GLS", "INS"] as const;
/** The parts of a USS panel. */
export const USS_PARTS = ["SKID", "CASE"] as const;
/** Every part an LV order can be made of. */
export const LV_PARTS = [...MB_PARTS, ...USS_PARTS] as const;
export type MbPart = (typeof LV_PARTS)[number];
/** The parts in the order the sheet's MB and LV plans put them (BODY, M.D., IN.D.T, IN.D.B, BOTT, HNG COV, Glass,
 *  Aluminum; ENCLOSURE, SKID BASE): the Plan Tracker's columns (#619). Every part has its place. */
const PLAN_ORDER: Record<MbPart, number> = { BOX: 0, DOOR: 1, ITD: 2, IBD: 3, BTM: 4, HNG: 5, GLS: 6, INS: 7, CASE: 8, SKID: 9 };
export const byPlanOrder = (a: MbPart, b: MbPart) => PLAN_ORDER[a] - PLAN_ORDER[b];

/** What an order made part by part is: a Double or Single meter box, or a
 *  USS panel. */
export type MbKind = "D" | "S" | "U";
export const MB_KIND_LABEL: Record<MbKind, string> = { D: "Double meter box", S: "Single meter box", U: "USS panel" };
/** The tag the tracker's order row wears. */
export const MB_KIND_TAG: Record<MbKind, string> = { D: "DM", S: "SM", U: "USS" };
/** What an order made part by part is, in words: its kind, or — a meter box whose product names neither DMB nor SMB
 *  (its parts still counted, three hinge covers a box, #273) — why it has none. Null: a one-piece panel. */
export function madeOfLabel(kind: MbKind | null, family: string): string | null {
  return kind ? MB_KIND_LABEL[kind] : family === "MB" ? "Meter box of no kind: its product names neither DMB nor SMB" : null;
}

/** How many of a part ONE box takes, where it is more than one: a meter box
 *  — Double and Single alike — has three hinge covers and two door glass
 *  holders. Every other part, and a USS panel's, is one a box. */
/** The pieces of a part one box (or panel) takes: the one table (lib/domain/rules/meterBoxPieces.ts). */
export function partPerBox(part: MbPart): number {
  return MB_PIECES.find((p) => p.part === part)?.perBox ?? 1;
}
/** The whole boxes a part's pieces make. */
function boxesOf(part: MbPart, pieces: number): number {
  return Math.floor(pieces / partPerBox(part));
}
/** What a part's row wears beside its name where a box takes several: "×3". */
export function partPerBoxTag(part: MbPart): string | null {
  const n = partPerBox(part);
  return n > 1 ? `×${n}` : null;
}
/** The same, in words — the tag's tooltip. Only a meter box takes several of a part, so it is "per box" whatever the
 *  product names (#273). */
export function partPerBoxWords(part: MbPart): string | null {
  const n = partPerBox(part);
  return n > 1 ? `${n} per box — counted in pieces` : null;
}

/** The ledger's item code of a part — apart from the transformers' codes
 *  (their monobloc box is "MB") and the panel's "PNL". */
export const MB_PART_ITEM: Record<MbPart, string> = {
  BOX: "MB-BOX", DOOR: "MB-DOOR", BTM: "MB-BTM", ITD: "MB-ITD", IBD: "MB-IBD", HNG: "MB-HNG", GLS: "MB-GLS", INS: "MB-INS",
  SKID: "USS-SKID", CASE: "USS-CASE",
};

export function mbPartOfItem(item: string): MbPart | null {
  return LV_PARTS.find((p) => MB_PART_ITEM[p] === item) ?? null;
}

/** The parts' names, short — the same for both meter boxes. */
export const MB_PART_LABEL: Record<MbPart, string> = {
  BOX: "Box assy", DOOR: "Main doors", BTM: "Bottom cover assy", ITD: "Inner top door assy",
  IBD: "Inner bottom door assy", HNG: "Hinge cover", GLS: "Door glass holder", INS: "Insulation cover",
  SKID: "Skid", CASE: "Case",
};
/** A part as the drawing names it: "DM Box assy", "SM Insulation cover", "Skid". */
export function mbPartName(part: MbPart, kind: MbKind | null): string {
  if (!kind || kind === "U") return MB_PART_LABEL[part];
  if (part === "DOOR" || part === "HNG" || part === "SKID" || part === "CASE") return MB_PART_LABEL[part];
  if (part === "INS" && kind === "D") return "DM Insulation cover 2.1";
  return `${kind}M ${MB_PART_LABEL[part]}`;
}

/** What one order made part by part is called whole: a box or a panel. */
function wholeWord(kind: MbKind | null): string {
  return kind === "D" || kind === "S" ? "box" : "panel";
}

/** What a ledger item code reads as on any screen — a panel, a whole box,
 *  a part. */
export function lvItemLabel(item: string, kind: MbKind | null = null): string {
  const part = mbPartOfItem(item);
  if (part) return mbPartName(part, kind);
  return item === LV_ITEM ? (kind ? `Whole ${wholeWord(kind)}` : "Panel") : item;
}

/** The kind an order's product names: "DMB GI V2.3" a double, "SMB …" a
 *  single meter box, "USS" a USS panel; anything else (an LSS panel, a meter
 *  box whose product names neither) has no kind. A meter box's parts are
 *  counted by its plan, not by this (#273). */
export function mbKindOfProduct(product: string | null | undefined): MbKind | null {
  const p = (product ?? "").toUpperCase();
  if (/(^|[^A-Z])DMB/.test(p)) return "D";
  if (/(^|[^A-Z])SMB/.test(p)) return "S";
  if (/(^|[^A-Z])USS([^A-Z]|$)/.test(p)) return "U";
  return null;
}

/** One part's position, all-time totals in the part's own pieces — its
 *  `required` the order's boxes times what one box takes; `delivered` is the
 *  box's. */
export interface MbPartState {
  part: MbPart;
  item: string;
  state: LvState;
}

/** The box where its slowest part stands, at every stage: the fewest whole
 *  boxes any part's pieces make. */
export function mbBoxState(required: number, parts: readonly MbPartState[], delivered: number): LvState {
  const min = (f: LvStateField) => (parts.length ? Math.min(...parts.map((p) => boxesOf(p.part, p.state[f]))) : 0);
  const state: LvState = { required, punch: min("punch"), bend: min("bend"), paint: min("paint"), delivered };
  // welded (the sheet's plans only): the whole box where its slowest welded part stands
  const welded = parts.filter((p) => p.state.weld !== undefined);
  if (welded.length) state.weld = Math.min(...welded.map((p) => boxesOf(p.part, p.state.weld!)));
  return state;
}

/** A part's states summed over a BoM's orders (the Plan Tracker's group row, #619). An order with no Press step counts
 *  its punch as pressed, one with no Weld on its plan owes no welding: the steps stay against the whole BoM. */
export function lvPartSum(states: readonly LvState[]): LvState {
  const tot = (f: (s: LvState) => number) => states.reduce((t, s) => t + f(s), 0);
  const sum: LvState = { required: tot((s) => s.required), punch: tot((s) => s.punch), bend: tot((s) => s.bend), paint: tot((s) => s.paint), delivered: tot((s) => s.delivered) };
  if (states.some((s) => s.punched !== undefined)) sum.punched = tot((s) => s.punched ?? s.punch);
  if (states.some((s) => s.weld !== undefined)) sum.weld = tot((s) => s.weld ?? s.required);
  return sum;
}

/** The box at the AVERAGE of its parts, at every stage (Beda 10-12, D221: the Plan Tracker's box row and stage cards):
 *  each part in whole boxes, every part the same weight, rounded to a whole box. A box made part by part reads
 *  further on than its slowest part (mbBoxState), which still rules Done, the stage filters and the outline. */
export function mbBoxAverage(required: number, parts: readonly MbPartState[], delivered: number): LvState {
  // the mean of the parts, rounded, but never "complete" while one part is still short of the boxes
  const avg = (list: readonly MbPartState[], f: (s: LvState) => number) => {
    if (!list.length) return 0;
    const boxes = list.map((p) => boxesOf(p.part, f(p.state)));
    const mean = Math.round(boxes.reduce((t, b) => t + b, 0) / boxes.length);
    return mean >= required && boxes.some((b) => b < required) ? Math.max(0, required - 1) : mean;
  };
  const state: LvState = { required, punch: avg(parts, (s) => s.punch), bend: avg(parts, (s) => s.bend), paint: avg(parts, (s) => s.paint), delivered };
  const welded = parts.filter((p) => p.state.weld !== undefined);
  if (welded.length) state.weld = avg(welded, (s) => s.weld!);
  return state;
}
