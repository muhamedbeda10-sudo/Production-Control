import { traceHref } from "@/lib/domain/links";
import { shortMo } from "@/lib/domain/look";

// The orders and the models (BoM) an answer names, made links in its words (ADR 0142): the server says which they are, so nothing the model
// wrote becomes an address.

const safe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Puts a link on each order and each model these words name; not `linked`: the order's number is only made short. */
export function withOrders(orders: readonly string[], boms: readonly string[] = [], linked = true): (text: string) => string {
  const named = [...new Set([...orders, ...boms])].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!named.length) return (text) => text;
  // an Arabic letter may stand joined before a number (و, ب, ل)
  const find = new RegExp(`(?<![A-Za-z0-9/-])(?:${named.map(safe).join("|")})(?![\\p{L}\\p{N}]|[/-][\\p{L}\\p{N}])`, "gu");
  const link = (word: string, to: { mo?: string; bom?: string }) => (linked ? `[${word}](${traceHref(to)})` : word);
  // an order's number stands short beside its model, as on the cards
  return (text) => text.replace(find, (it) => (orders.includes(it) ? link(shortMo(it), { mo: it }) : link(it, { bom: it })));
}
