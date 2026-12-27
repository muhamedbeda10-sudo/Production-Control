// The orders followed over a period (#1362, Beda 27-12): each order that is open, or that finished or was worked on in it, with what was
// worked on it, and whether it stopped, is late or will be late. Every figure and rule is another page's own: the pieces
// are placed as Working now places them, the finish is the Finished page's, late and will be late are the Orders page's,
// stopped is the work that stopped (ADR 0063). Here they are only put on one row. Pure.
import { HELD_LABEL } from "@/lib/domain/orderBoard";
import type { CallRow } from "@/lib/domain/orderCalls";
import type { ProductLine } from "@/lib/domain/lines";
import type { FinishedRow, WorkBy } from "./ordersNow";

export interface FollowRow {
  line: ProductLine; mo: string; bom: string; soi: string; customer: string; type: string;
  /** Pieces that the papers of the period placed on it, and at which stages. */ pieces: number; stages: string[];
  /** Whole units finished in the period; null when no earlier day is there to count from. */ units: number | null;
  /** All its units came to be made in the period. */ finished: boolean;
  left: number; due: string | null; daysLate: number | null;
  /** The day it is expected, where it is not late and will be. */ lateOn: string | null;
  /** The station it needs next and what holds it there; empty once it is finished. */ next: string; holds: string;
  lastPaper: string | null; stopped: boolean;
}
type Open = Pick<CallRow, "line" | "mo" | "bom" | "soi" | "customer" | "type" | "left" | "due" | "daysLate" | "expected" | "group" | "held" | "holds">;

const up = (s: string) => s.trim().toUpperCase();

export function followRows(x: {
  from: string; to: string; open: readonly Open[]; finished: readonly FinishedRow[]; work: ReadonlyMap<string, readonly WorkBy[]>;
  /** Units made of each order by the period's end, and before it began (null: the app holds no day before it). */
  made: ReadonlyMap<string, number>; before: ReadonlyMap<string, number> | null;
  lastPaper: ReadonlyMap<string, string>; stopped: ReadonlySet<string>;
}): FollowRow[] {
  const seen = new Set<string>();
  const row = (o: Pick<Open, "line" | "mo" | "bom" | "soi" | "customer" | "type" | "due">, rest: Pick<FollowRow, "finished" | "left" | "daysLate" | "lateOn" | "next" | "holds">): FollowRow[] => {
    const k = up(o.mo);
    if (!k || seen.has(k)) return []; // an order on two months' plans is one row, its first
    seen.add(k);
    const work = x.work.get(k) ?? [];
    return [{
      line: o.line, mo: o.mo, bom: o.bom, soi: o.soi, customer: o.customer, type: o.type, due: o.due,
      pieces: work.reduce((n, w) => n + w.pieces, 0), stages: [...new Set(work.map((w) => w.stage))],
      // a count or a fix can take units off: nothing was finished then
      units: x.before && Math.max(0, (x.made.get(k) ?? 0) - (x.before.get(k) ?? 0)),
      lastPaper: x.lastPaper.get(k) ?? null, stopped: rest.left > 0 && x.stopped.has(k), ...rest,
    }];
  };
  const rows = [
    ...x.open.filter((o) => o.left > 0).flatMap((o) => row(o, { finished: false, left: o.left, daysLate: o.daysLate, lateOn: o.group === "soon" ? o.expected : null, next: HELD_LABEL[o.held], holds: o.holds })),
    // made in the period; or made before it, with papers of the period still placed on it
    ...x.finished.map((o) => ({ ...o, finished: o.madeOn !== null && o.madeOn >= x.from && o.madeOn <= x.to })).filter((o) => o.finished || x.work.has(up(o.mo)))
      .flatMap((o) => row(o, { finished: o.finished, left: 0, daysLate: null, lateOn: null, next: "", holds: "" })),
  ];
  return rows.sort((a, b) => (b.daysLate ?? 0) - (a.daysLate ?? 0) || b.pieces - a.pieces || a.mo.localeCompare(b.mo));
}

/** The orders of a period in four counts, for the assistant's first words. */
export interface FollowCounts { worked: number; finished: number; stopped: number; willBeLate: number }
export const followCounts = (rows: readonly FollowRow[]): FollowCounts => ({
  worked: rows.filter((r) => r.pieces > 0).length, finished: rows.filter((r) => r.finished).length,
  stopped: rows.filter((r) => r.stopped).length, willBeLate: rows.filter((r) => r.lateOn !== null).length,
});
