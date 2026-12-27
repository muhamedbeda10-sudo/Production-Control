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
  /** The first day the app holds: an order made then was made then or before, and on no day of the period. */ first: string | null;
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
      // a meter box row can hold several orders ("A + B"): its last paper is the latest on any
      lastPaper: k.split(/\s*\+\s*/).map((mo) => x.lastPaper.get(mo) ?? "").sort().at(-1) || null, stopped: x.stopped.has(k), ...rest,
    }];
  };
  // made on a day of the period; one made before it is here only for the papers of the period still placed on it
  const made = x.finished.filter((o) => o.madeOn !== null && o.madeOn !== x.first && o.madeOn >= x.from && o.madeOn <= x.to), ended = new Set(made.map((o) => up(o.mo)));
  const rows = [
    // an order with units left stands before a month's part of it that is made; one all made and not handed over in time is late still
    ...x.open.filter((o) => o.left > 0 || o.daysLate !== null).sort((a, b) => Number(a.left <= 0) - Number(b.left <= 0))
      .flatMap((o) => row(o, { finished: o.left <= 0 && ended.has(up(o.mo)), left: o.left, daysLate: o.daysLate, lateOn: o.group === "soon" ? o.expected : null, next: HELD_LABEL[o.held], holds: o.holds })),
    ...made.flatMap((o) => row(o, { finished: true, left: 0, daysLate: null, lateOn: null, next: "", holds: "" })),
    ...x.finished.filter((o) => x.work.has(up(o.mo))).flatMap((o) => row(o, { finished: false, left: 0, daysLate: null, lateOn: null, next: "", holds: "" })),
  ];
  return rows.sort((a, b) => (b.daysLate ?? 0) - (a.daysLate ?? 0) || b.pieces - a.pieces || a.mo.localeCompare(b.mo));
}

/** The orders of a period in five counts, for the assistant's first words. */
export interface FollowCounts { worked: number; finished: number; stopped: number; late: number; willBeLate: number }
export const followCounts = (rows: readonly FollowRow[]): FollowCounts => ({
  worked: rows.filter((r) => r.pieces > 0).length, finished: rows.filter((r) => r.finished).length,
  stopped: rows.filter((r) => r.stopped).length, late: rows.filter((r) => r.daysLate !== null).length, willBeLate: rows.filter((r) => r.lateOn !== null).length,
});
