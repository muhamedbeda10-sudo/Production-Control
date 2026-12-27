import { traceHref } from "@/lib/domain/links";

// The orders and the models (BoM) an answer names, made links in its words (ADR 0142): the server says which they are, so nothing the model
// wrote becomes an address.

const safe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Puts a link on each order and each model these words name. */
export function withOrders(orders: readonly string[], boms: readonly string[] = []): (text: string) => string {
  const named = [...new Set([...orders, ...boms])].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!named.length) return (text) => text;
  // an Arabic letter may stand joined before a number (و, ب, ل)
  const find = new RegExp(`(?<![A-Za-z0-9/-])(?:${named.map(safe).join("|")})(?![\\p{L}\\p{N}]|[/-][\\p{L}\\p{N}])`, "gu");
  return (text) => text.replace(find, (it) => `[${it}](${traceHref(orders.includes(it) ? { mo: it } : { bom: it })})`);
}
