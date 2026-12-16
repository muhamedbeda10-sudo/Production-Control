// A request's numbers and their state now (#998, Beda 16-12): each number it names (an MO, an SOI, an FG …) matched to the
// orders of the three plans (lib/tracking/managementReport.ts orderStates: the engine's figures, the delay note), and the
// draft reply written from them. No figure of its own: what is done, left, late and why are the engine's.

import { refKindOf, refsOf, type RefKind } from "@/lib/domain/requests";
import { LINE_LABEL, type ProductLine } from "@/lib/domain/lines";
import { reasonOf, type OrderState } from "./managementReport";

/** One number of a request and the orders it names (none: not on the plans). */
export interface RequestItem { ref: string; kind: RefKind; orders: OrderState[] }

const norm = (s: string) => s.trim().toUpperCase();

/** Whether an order is one a number names: its MO (or the MO's own number after its last "/MO/"), SOI, SO or FG. */
export function orderNamed(o: Pick<OrderState, "mo" | "soi" | "so" | "fg">, ref: string): boolean {
  const r = norm(ref);
  if (!r) return false;
  const mo = norm(o.mo);
  return mo === r || (mo !== "" && mo.endsWith(`/${r}`)) || norm(o.soi) === r || norm(o.so) === r || norm(o.fg) === r;
}

/** Each number of a request with the orders it names, in the plans' order. */
export function requestItems(refs: readonly string[], orders: readonly OrderState[]): RequestItem[] {
  return refsOf(refs).map((ref) => ({ ref, kind: refKindOf(ref), orders: orders.filter((o) => orderNamed(o, ref)) }));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A day as an email writes it: 20-Dec-2026. */
export function emailDay(iso: string | null): string {
  const m = iso && /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])}-${MONTHS[Number(m[2]) - 1]}-${m[1]}` : "—";
}

/** One order's state in one line, as the reply and the screen say it. */
export function orderLine(o: OrderState): string {
  const what = [o.mo || "No MO", o.soi && `SOI ${o.soi}`, o.fg || o.product, `${LINE_LABEL[o.line]}`].filter(Boolean).join(" · ");
  const made = `${o.done} of ${o.planned} done, ${o.remaining} left`;
  if (o.status === "Completed") return `${what}: completed (${o.planned} of ${o.planned}).`;
  if (o.status === "Delayed") {
    return [`${what}: ${made}. Delayed (due ${emailDay(o.due)}).`, o.reason.trim() && `Reason: ${reasonOf(o)}.`, o.action && `Action: ${o.action}.`,
      `Expected completion: ${emailDay(o.expected ?? o.projected)}.`].filter(Boolean).join(" ");
  }
  return [`${what}: ${made}. In progress`, o.due && `, due ${emailDay(o.due)}`, o.projected && `, expected ${emailDay(o.projected)}`, o.atRisk ? " (at risk)." : "."].filter(Boolean).join("");
}

/** The request as the reply answers it. */
export interface ReplyOf { fromName: string; subject: string; answer: string; items: readonly RequestItem[] }

/** A draft reply in English from the request's numbers as of `asOf` (the newest recorded day): each order's state, the
 *  delay reason and recovery plan of a delayed one and its expected completion, then the answer typed on the request.
 *  Beda reviews and sends it himself. */
export function draftReply(r: ReplyOf, asOf: string | null): string {
  const first = r.fromName.trim().split(/\s+/)[0] || "Sir";
  const lines: string[] = [`Dear ${first},`, ""];
  if (r.items.length) {
    lines.push(`Please find below the status${asOf ? ` as of ${emailDay(asOf)}` : ""}:`, "");
    // an order two numbers name (its SOI and its MO) is said once, under the first (#1023)
    const said = new Set<string>();
    for (const i of r.items) {
      if (!i.orders.length) { lines.push(`- ${i.ref}: not on the current plans.`); continue; }
      const fresh = i.orders.filter((o) => !said.has(o.key));
      for (const o of fresh) said.add(o.key);
      if (!fresh.length) continue;
      if (fresh.length > 1 || i.kind !== "mo") lines.push(`${i.ref} (${fresh.length} MO${fresh.length === 1 ? "" : "s"}):`);
      for (const o of fresh) lines.push(`- ${orderLine(o)}`);
    }
    lines.push("");
  }
  if (r.answer.trim()) lines.push(r.answer.trim(), "");
  lines.push("Best regards,");
  return lines.join("\n");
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
