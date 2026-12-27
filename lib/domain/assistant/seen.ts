// What an answer is about (#1328): when its reads were narrowed to one order, model, machine or line, the app draws that
// thing under the words with its own card (#1355). The model has no say in it, and no figure of the card is its own.

import { isProductLine } from "@/lib/domain/lines";
import type { LookAsk } from "@/lib/domain/look";

export type Seen = LookAsk & { kind: "order" | "bom" | "machine" | "line" };

/** What one read was narrowed to. A line counts only where the read is of the line itself, not of its orders. */
const OF_LINE: ReadonlySet<string> = new Set(["lines", "unitsByDay"]);
export function seenIn(set: string, one: (column: string) => string | null, day: string): Seen[] {
  const mo = one("mo"), bom = one("bom"), machine = one("machine"), line = one("line");
  if (mo) return [{ kind: "order", id: mo, day }];
  if (bom) return [{ kind: "bom", id: bom, day }];
  if (machine) return [{ kind: "machine", id: machine, day }];
  return line && isProductLine(line) && OF_LINE.has(set) ? [{ kind: "line", id: line, line, day }] : [];
}

/** The one thing to draw, or none: two orders or two machines are a comparison, and a table shows that better. */
export function lookOf(seen: readonly Seen[], said: { orders: readonly string[]; boms: readonly string[]; words: string }): LookAsk | null {
  if (/^\s*\|.*\|\s*$/m.test(said.words)) return null;
  const of = (kind: Seen["kind"]): Seen | null => { const all = seen.filter((s) => s.kind === kind); return all.length && new Set(all.map((s) => s.id)).size === 1 ? all[all.length - 1] : null; };
  const order = of("order"), bom = of("bom");
  if (order && said.orders.length === 1 && said.orders[0] === order.id) return order;
  if (bom && said.boms.length === 1 && said.boms[0] === bom.id) return bom;
  // an answer that names orders is about them, and not about the machine or the line they were found on
  return said.orders.length || said.boms.length ? null : of("machine") ?? of("line");
}
