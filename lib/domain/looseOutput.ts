import { capsFor, spreadOverGroup, type ChainState } from "./groupSpread";
import { DELIVERED_STAGE, SHOTBLAST_STAGE } from "./constants";

// LOOSE OUTPUT — Daily log rows recorded on a BOM with no MO (the Daily log's
// own form for transformers has no MO field, and older logs had no MO
// column). They count on no order: the tracker, the ERP closings and the
// fill order cannot see them. Spreading one puts its pieces on the BOM's
// open MOs in the fill order, each MO taking only the room its chain leaves
// it — the same rule as a total typed on the BOM's merged row.

/** A BOM with loose output, as the tracker's banner lists it. */
export interface LooseBom {
  bom: string;
  rows: number;
  /** What the rows carry, by stage and component. */
  parts: { dept: string; item: string; qty: number }[];
}

export interface LooseRow {
  id: number;
  dept: string;
  item: string;
  qty: number;
  /** Its Close-out log row was already worked by the office — the row may only
   *  move whole onto one MO, never be split (its Close-out quantity would no
   *  longer match). */
  closeoutWorked: boolean;
}

/** One open MO of the BOM in the fill order, and where it stands on one
 *  component — what the rows are spread against. */
export interface LooseMember { mo: string; state: ChainState }

export type LoosePlan =
  | { id: number; kind: "whole"; mo: string; qty: number }
  | { id: number; kind: "split"; parts: { mo: string; qty: number }[]; left: number }
  | { id: number; kind: "skip"; reason: string };

/** The chain's stages in the order a piece passes them: rows are spread in
 *  this order, so the cut a row brings gives the welding after it room. */
const STAGE_RANK: Record<string, number> = { Cut: 0, Welding: 1, [SHOTBLAST_STAGE]: 2, Painting: 3, [DELIVERED_STAGE]: 4 };
const FIELD: Record<string, keyof Pick<ChainState, "cut" | "weld" | "shp" | "paint" | "delivered">> = {
  Cut: "cut", Welding: "weld", [SHOTBLAST_STAGE]: "shp", Painting: "paint", [DELIVERED_STAGE]: "delivered",
};

/** Where each loose row goes. `rows` in the order they were recorded; the
 *  members of each component in the fill order — their states are moved on
 *  as the rows land (a copy: the caller's are left alone). */
export function planLooseRows(rows: readonly LooseRow[], members: ReadonlyMap<string, readonly LooseMember[]>): LoosePlan[] {
  const states = new Map([...members].map(([item, list]) => [item, list.map((m) => ({ mo: m.mo, state: { ...m.state } }))]));
  const ordered = [...rows].sort((a, b) => (STAGE_RANK[a.dept] ?? 9) - (STAGE_RANK[b.dept] ?? 9));
  const plan: LoosePlan[] = [];
  for (const r of ordered) {
    const field = FIELD[r.dept];
    const list = states.get(r.item) ?? [];
    if (!field || !(r.qty > 0)) { plan.push({ id: r.id, kind: "skip", reason: "not a stage's output" }); continue; }
    if (list.length === 0) { plan.push({ id: r.id, kind: "skip", reason: "the BOM has no open order needing it" }); continue; }
    const spread = spreadOverGroup(list.map((m) => ({ mo: m.mo, capAdd: capsFor(m.state, r.dept).add, capSub: 0 })), r.qty);
    if (spread.alloc.length === 0) { plan.push({ id: r.id, kind: "skip", reason: "no open order has room for it at this stage" }); continue; }
    if (r.closeoutWorked && (spread.alloc.length > 1 || spread.left > 0)) {
      plan.push({ id: r.id, kind: "skip", reason: "its Close-out log row is already worked — it can only move whole onto one MO" });
      continue;
    }
    for (const a of spread.alloc) {
      const m = list.find((x) => x.mo === a.mo)!;
      m.state[field] += a.qty;
    }
    plan.push(spread.alloc.length === 1 && spread.left === 0
      ? { id: r.id, kind: "whole", mo: spread.alloc[0].mo, qty: r.qty }
      : { id: r.id, kind: "split", parts: spread.alloc, left: spread.left });
  }
  return plan;
}

/** A plan's outcome in a line, for the confirmation of what was done. */
export function loosePlanWords(plan: readonly LoosePlan[]): string {
  const moved = plan.filter((p) => p.kind !== "skip").length;
  const skipped = plan.length - moved;
  const left = plan.reduce((s, p) => s + (p.kind === "split" ? p.left : 0), 0);
  return [
    moved ? `${moved} row${moved === 1 ? "" : "s"} put on ${moved === 1 ? "its" : "their"} MOs in the fill order` : "",
    left ? `${left} piece${left === 1 ? "" : "s"} found no room and stay on the BOM` : "",
    skipped ? `${skipped} left as ${skipped === 1 ? "it was" : "they were"}` : "",
  ].filter(Boolean).join("; ") || "Nothing to spread.";
}
