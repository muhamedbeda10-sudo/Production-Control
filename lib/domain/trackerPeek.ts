// One transformer order as the Plan Tracker reads it, small enough for a
// card (the 3D Floor's journey reads it — lib/domain/floorJourney.ts). Built
// from the tracker's own rows — the same numbers the sheet shows, nothing
// computed a second way.

import { DELIVERED_STAGE, ITEMS, ITEM_NAME, STAGE_SHORT, TRACKER_STAGE_ORDER, deptLabel, stageValue, trackerStagesFor, type Item } from "./constants";
import type { HoldView } from "./hold";
import type { ProductLine } from "./lines";

export interface TrackerPeekStage {
  key: string;
  /** The column head, short (Fab / Weld / …). */
  label: string;
  /** The stage's name in full, for the head's tooltip. */
  full: string;
}

export interface TrackerPeekPart {
  /** The ledger's item code (CF, TC, … or a panel's). */
  key: string;
  name: string;
  /** What the plant itself makes: the order quantity less what is outsourced. */
  target: number;
  /** Outsourced pieces — never made in-house. */
  osp: number;
  /** One figure per stage of `stages`; null where the part skips the stage. */
  cells: (number | null)[];
  /** Only on a part pressed after its punch (a meter box's box and bottom
   *  cover): the punched — its Punching cell is then the pressed. */
  punched?: number;
}

export interface TrackerPeek {
  line: ProductLine;
  mo: string;
  bom: string;
  soi: string | null;
  customer: string | null;
  required: number;
  complete: number;
  remaining: number;
  achievement: number | null;
  /** Closed | On hold | Open — as the tracker's Status column writes it. */
  status: "Closed" | "On hold" | "Open";
  holdNote: string | null;
  urgent: boolean;
  priority: boolean;
  months: string[];
  stages: TrackerPeekStage[];
  parts: TrackerPeekPart[];
  /** What `complete` counts, in the plant's words. */
  unit: string;
}

interface PeekBase {
  mo: string;
  bom: string;
  soi: string | null;
  customer: string | null;
  urgent: boolean;
  priority: boolean;
  complete: number;
  remaining: number;
  achievement: number | null;
  status: string;
  hold: HoldView;
  months: string[];
}

/** The transformer tracker's row, as far as the popup reads it. */
export interface TrPeekRow extends PeekBase {
  required: number;
  items: Record<Item, { cut: number; weld: number; paint: number; shp: number; delivered: number; osp: number; excluded: boolean; eligible: boolean }>;
}

const statusOf = (r: PeekBase): TrackerPeek["status"] => (r.status === "closed" ? "Closed" : r.hold.onHold ? "On hold" : "Open");

const head = (r: PeekBase) => ({
  mo: r.mo, bom: r.bom, soi: r.soi, customer: r.customer,
  complete: r.complete, remaining: r.remaining, achievement: r.achievement,
  status: statusOf(r), holdNote: r.hold.onHold ? r.hold.holdNote : null,
  urgent: r.urgent, priority: r.priority, months: r.months,
});

/** A transformer order: one line per component the order needs (the N/A ones
 *  left out), its stages in the tracker's order. */
export function trTrackerPeek(r: TrPeekRow): TrackerPeek {
  const parts = ITEMS.filter((it) => r.items[it].eligible && !r.items[it].excluded).map((it): TrackerPeekPart => {
    const c = r.items[it];
    const own = trackerStagesFor(it);
    const target = Math.max(0, r.required - c.osp);
    return {
      key: it,
      name: ITEM_NAME[it],
      target,
      osp: c.osp,
      cells: TRACKER_STAGE_ORDER.map((s) => (own.includes(s) ? stageValue(c, s) : null)),
    };
  });
  return {
    line: "TR",
    ...head(r),
    required: r.required,
    stages: TRACKER_STAGE_ORDER.map((s) => ({ key: s, label: STAGE_SHORT[s], full: s === DELIVERED_STAGE ? "Delivered" : deptLabel(s) })),
    parts,
    unit: "sets",
  };
}
