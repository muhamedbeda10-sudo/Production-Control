import { traceHref } from "@/lib/domain/links";

// The orders an answer names, made links in its words (ADR 0142): the server says which they are, so nothing the model
// wrote becomes an address.

const safe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The answer with a link on each order it names. A line of figures keeps its plain name. */
export function withOrders(text: string, orders: readonly string[]): string {
  const named = [...new Set(orders)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!named.length) return text;
  // an Arabic letter may stand joined before a number (و, ب, ل)
  const find = new RegExp(`(?<![A-Za-z0-9/-])(?:${named.map(safe).join("|")})(?![\\p{L}\\p{N}]|[/-][\\p{L}\\p{N}])`, "gu");
  return text.split("\n").map((l) => (/^\s*=/.test(l) ? l : l.replace(find, (mo) => `[${mo}](${traceHref({ mo })})`))).join("\n");
}
