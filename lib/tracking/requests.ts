// A request's numbers and their state now (#998, Beda 16-12): each number it names (an MO, an SOI, an FG, a BoM …) matched
// to the orders of the three plans (lib/tracking/managementReport.ts orderStates: the engine's figures, the delay note).
// No figure of its own, and no reply: Claude writes one through the API when Beda asks (#1037).

import { refKindOf, refsOf, type RefKind } from "@/lib/domain/requests";
import type { ProductLine } from "@/lib/domain/lines";
import type { OrderState } from "./managementReport";
import type { OrderParts } from "./engine";

/** An order as a request reads it: its state now, its BoM and each component's whole sets through its last stage (the
 *  engine's Parts window, #1037). */
export type RequestOrder = OrderState & { bom: string; parts: { component: string; ready: number }[] };

/** The plans' orders with their BoM and components' sets ready, joined by the engine's order key. */
export function requestOrdersOf(states: readonly OrderState[], parts: readonly OrderParts[]): RequestOrder[] {
  const byKey = new Map(parts.map((p) => [p.key, p]));
  return states.map((o) => {
    const p = byKey.get(o.key.slice(o.key.indexOf("|") + 1));
    return { ...o, bom: p?.bom ?? "", parts: (p?.components ?? []).filter((c) => c.stages.length).map((c) => ({ component: c.component, ready: Math.min(...c.stages.map((s) => s.done)) })) };
  });
}

/** One number of a request and the orders it names (none: on no plan). */
export interface RequestItem { ref: string; kind: RefKind; orders: RequestOrder[] }

const norm = (s: string) => s.trim().toUpperCase();

/** Whether an order is one a number names: its MO (or the MO's own number after its last "/MO/"), SOI, SO, FG or BoM. */
export function orderNamed(o: Pick<RequestOrder, "mo" | "soi" | "so" | "fg"> & { bom?: string }, ref: string): boolean {
  const r = norm(ref);
  if (!r) return false;
  const mo = norm(o.mo);
  return mo === r || (mo !== "" && mo.endsWith(`/${r}`)) || norm(o.soi) === r || norm(o.so) === r || norm(o.fg) === r || (!!o.bom && norm(o.bom) === r);
}

/** Each number of a request with the orders it names, in the plans' order. */
export function requestItems(refs: readonly string[], orders: readonly RequestOrder[]): RequestItem[] {
  return refsOf(refs).map((ref) => ({ ref, kind: refKindOf(ref), orders: orders.filter((o) => orderNamed(o, ref)) }));
}

/** A request's orders counted once each (an order two numbers name counts once, #1023), and its numbers on no plan. */
export interface ItemCounts { orders: number; delayed: number; doing: number; done: number; missing: number }
export function itemsCounts(items: readonly RequestItem[]): ItemCounts {
  const orders = [...new Map(items.flatMap((i) => i.orders).map((o) => [o.key, o])).values()];
  const count = (s: OrderState["status"]) => orders.filter((o) => o.status === s).length;
  return { orders: orders.length, delayed: count("Delayed"), doing: count("In Progress"), done: count("Completed"), missing: items.filter((i) => !i.orders.length).length };
}

/** A request's orders in short, for a list or a report cell: "3 MOs: 1 delayed, 1 in progress, 1 completed · 1 not on the plans". */
export function itemsSummary(items: readonly RequestItem[]): string {
  const c = itemsCounts(items);
  const parts = ([["delayed", c.delayed], ["in progress", c.doing], ["completed", c.done]] as const).filter(([, n]) => n).map(([w, n]) => `${n} ${w}`);
  return [c.orders ? `${c.orders} MO${c.orders === 1 ? "" : "s"}: ${parts.join(", ")}` : "", c.missing ? `${c.missing} not on the plans` : ""].filter(Boolean).join(" · ");
}
/** The lines a request's orders are on, each once. */
export const itemLines = (items: readonly RequestItem[]): ProductLine[] => [...new Set(items.flatMap((i) => i.orders.map((o) => o.line)))];
