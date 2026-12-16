// A request's numbers and their state now (#998, Beda 16-12): each number it names (an MO, an SOI, an FG …) matched to the
// orders of the three plans (lib/tracking/managementReport.ts orderStates: the engine's figures, the delay note), and the
// draft reply written from them. No figure of its own: what is done, left, late and why are the engine's.

import { refKindOf, refsOf, type RefKind } from "@/lib/domain/requests";
import type { ProductLine } from "@/lib/domain/lines";
import { reasonOf, type OrderState } from "./managementReport";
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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A day as an email writes it: 20-Dec-2026. */
export function emailDay(iso: string | null): string {
  const m = iso && /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])}-${MONTHS[Number(m[2]) - 1]}-${m[1]}` : "—";
}

/** A day short, as a line of the reply says it: 20-Dec (the year is in the reply's head). */
const shortDay = (iso: string | null) => emailDay(iso).replace(/-\d{4}$/, "");
/** An MO's own number: SF01/MO/20099-003 -> 20099-003. */
const moNo = (mo: string) => mo.slice(mo.lastIndexOf("/") + 1) || "No MO";
const isDone = (o: OrderState) => o.status === "Completed" || o.remaining <= 0;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** An open order in one short line (Beda 16-12: what is left, late or not, when it is expected, why). */
export function orderLine(o: OrderState, tag = ""): string {
  const when = o.expected ?? o.projected;
  return [`${moNo(o.mo)}${tag && ` (${tag})`}: ${o.remaining} left`,
    o.status === "Delayed" ? `, late (due ${shortDay(o.due)})` : o.atRisk ? ", at risk" : !when && o.due ? `, due ${shortDay(o.due)}` : "",
    when ? `, expected ${shortDay(when)}` : "", ".", o.status === "Delayed" && o.reason.trim() ? ` ${reasonOf(o)}.` : ""].join("");
}

/** A BoM's open orders in one line (#1037): what is left, what each component still has to make (its whole sets through
 *  its last stage, summed over the open MOs), the latest expected finish and the delay reasons. */
export function bomLine(ref: string, orders: readonly RequestOrder[]): string {
  const open = orders.filter((o) => !isDone(o));
  const left = open.reduce((n, o) => n + o.remaining, 0);
  const short = new Map<string, number>();
  for (const o of open) for (const c of o.parts) short.set(c.component, (short.get(c.component) ?? 0) + Math.max(o.planned - c.ready, 0));
  const toMake = [...short].filter(([, n]) => n > 0).map(([c, n]) => `${c} ${n}`).join(", ");
  const expected = open.map((o) => o.expected ?? o.projected).filter((d): d is string => !!d).sort().at(-1) ?? null;
  const reasons = [...new Set(open.filter((o) => o.status === "Delayed" && o.reason.trim()).map((o) => reasonOf(o)))];
  return [`${ref}: ${left} left`, toMake && ` (short: ${toMake})`, expected && `, expected ${shortDay(expected)}`, ".", reasons.length ? ` ${reasons.join("; ")}.` : ""].join("");
}

/** The request as the reply answers it. */
export interface ReplyOf { fromName: string; subject: string; answer: string; items: readonly RequestItem[] }

/** At most this many open MOs are listed one a line; the rest are counted (Beda 16-12: a manager's reply, ~10 lines). */
export const REPLY_MO_LINES = 12;

/** A draft reply in English from the request's numbers as of `asOf` (the newest recorded day), short as a manager reads
 *  it (Beda 16-12): the open and late orders one line each (left, late, expected, reason) under the number that names
 *  them, a BoM one line (#1037), the numbers all done in one line, the numbers on no plan in one line, then the answer
 *  typed on the request. Each order is said once. Beda reviews and sends it himself. */
export function draftReply(r: ReplyOf, asOf: string | null): string {
  const first = r.fromName.trim().split(/\s+/)[0] || "Sir";
  const lines: string[] = [`Dear ${first},`, ""];
  if (r.items.length) {
    const body: string[] = [], allDone: string[] = [], missing: string[] = [];
    const lineTag = new Set(r.items.flatMap((i) => i.orders.map((o) => o.line))).size > 1;
    // an order two numbers name (its SOI and its MO) is said once, under the first (#1023)
    const said = new Set<string>();
    let moLines = 0, moMore = 0;
    for (const i of r.items) {
      if (!i.orders.length) { missing.push(i.kind === "mo" ? moNo(i.ref) : i.ref); continue; }
      const fresh = i.orders.filter((o) => !said.has(o.key));
      for (const o of fresh) said.add(o.key);
      if (!fresh.length) continue;
      const open = fresh.filter((o) => !isDone(o)), done = fresh.length - open.length;
      if (!open.length) { allDone.push(i.kind === "mo" ? moNo(i.ref) : `${i.ref} (${plural(done, "MO")})`); continue; }
      if (i.kind === "bom") { body.push(`- ${bomLine(i.ref, fresh)}`); continue; }
      const shown = open.slice(0, Math.max(REPLY_MO_LINES - moLines, 0));
      moLines += shown.length; moMore += open.length - shown.length;
      if (!shown.length) continue;
      const say = (o: OrderState) => orderLine(o, lineTag ? o.line : "");
      const head = done ? `${i.ref} (${done} of ${fresh.length} MOs done)` : i.ref;
      if (i.kind === "mo" && fresh.length === 1) body.push(`- ${say(shown[0])}`);
      else if (shown.length === 1 && open.length === 1) body.push(`- ${head}: ${say(shown[0])}`);
      else body.push(`${head}:`, ...shown.map((o) => `  - ${say(o)}`));
    }
    if (moMore) body.push(`- ${plural(moMore, "more open MO")}: in the app.`);
    if (allDone.length) body.push(`- Completed: ${allDone.join(", ")}.`);
    if (missing.length) body.push(`- Not on our plans: ${missing.join(", ")}.`);
    lines.push(`Status as of ${asOf ? emailDay(asOf) : "today"}:`, ...body, "");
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
