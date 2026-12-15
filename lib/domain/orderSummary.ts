// The Plan Tracker's Summary view (Beda 15-12, #862): one row per order, ten columns, read off the same rows the
// Detailed grid draws (no figure of its own: made / left / progress are the engine's; the stage it waits at is the
// grid's own bottleneck, `rowBottleneck` / `lvRowBottleneck` / `lvBottleneck`).
import { ITEM_NAME } from "./constants";
import { deptLabel } from "./terms";
import { orderStatusText, type LvSummaryRow, type MasterSummaryRow } from "./trackerSummary";
import { lvBottleneck, lvRowBottleneck, rowBottleneck, type MakeStage } from "./trackerView";
import type { MbPartState } from "./meterBox";

export interface OrderSummary {
  mo: string;
  bom: string;
  customer: string;
  required: number;
  made: number;
  left: number;
  /** The engine's Achievement (every stage counted), 0..1, or null. */
  progress: number | null;
  /** Open / Closed / On hold / Cancelled. */
  status: string;
  /** The engine's delivery word for the order (Delayed …), "" when none. */
  delivery: string;
  /** The order's one due day (ISO), or null. */
  due: string | null;
  /** Where the order waits: the component (or part) and the stage holding it back; "" not started or done. */
  waitAt: string;
  urgent: boolean;
}

/** The engine's due day and delivery word of each order, by MO. */
export type OrderDues = Readonly<Record<string, { status: string; due: string | null }>>;

const MAKE_WORD: Record<MakeStage, string> = { Cut: "Cutting", Welding: "Welding", ShotBlast: "Shot blasting", Finish: "Finish" };

export function trOrderSummary(r: MasterSummaryRow & { customer: string | null }, dues: OrderDues): OrderSummary {
  const closed = r.status === "closed" || r.hold.onHold;
  const bn = closed ? null : rowBottleneck(r.required, r.items);
  const due = dues[r.mo];
  return {
    mo: r.mo, bom: r.bom, customer: r.customer ?? "", required: r.required, made: r.complete, left: r.remaining,
    progress: r.achievement ?? null, status: orderStatusText(r, r.required), delivery: due?.status ?? "", due: due?.due ?? null,
    waitAt: bn ? `${ITEM_NAME[bn.item]} · ${MAKE_WORD[bn.stage]}` : "", urgent: r.urgent,
  };
}

export function lvOrderSummary(r: LvSummaryRow & { parts: MbPartState[] | null }, dues: OrderDues): OrderSummary {
  const closed = r.status === "closed" || r.hold.onHold;
  const part = closed ? null : r.parts?.length ? lvRowBottleneck(r.parts) : null;
  const one = closed || part ? null : lvBottleneck(r.state);
  const due = dues[r.mo];
  return {
    mo: r.mo, bom: r.bom, customer: r.customer ?? "", required: r.state.required, made: r.complete, left: r.remaining,
    progress: r.achievement ?? null, status: orderStatusText(r, r.state.required), delivery: due?.status ?? "", due: due?.due ?? null,
    waitAt: part ? `${part.part} · ${deptLabel(part.col)}` : one ? deptLabel(one) : "", urgent: r.urgent,
  };
}
