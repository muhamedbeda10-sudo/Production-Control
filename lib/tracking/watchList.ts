// What the watches share (#509: the orders at risk, the work that stopped, the next ones): orders listed per line,
// counted on the lines a person sees, and worded as one Markdown table per line for the morning alert. Pure.
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";

/** A watch's orders, per line. */
export type ByLine<T> = Record<ProductLine, T[]>;

/** An empty list for every line. */
export const emptyByLine = <T>(): ByLine<T> => ({ TR: [], LV: [], MB: [] });

/** How many orders on these lines (all three by default). */
export const countOn = <T>(byLine: ByLine<T>, lines: readonly ProductLine[] = PRODUCT_LINES): number => lines.reduce((n, l) => n + byLine[l].length, 0);

/** The lines of `byLine` asked, by name. */
export const onLines = <T>(byLine: ByLine<T>, lines: readonly ProductLine[]): Partial<ByLine<T>> => Object.fromEntries(lines.map((l) => [l, byLine[l]]));

/** One Markdown table per line that has orders (an intro line first, a note last): its heading, its header, a row each. */
export function lineTables<T>(byLine: ByLine<T>, lines: readonly ProductLine[], t: { intro: string; header: readonly string[]; row: (o: T) => readonly (string | number)[]; heading?: (l: ProductLine) => string; note?: string }): string {
  const parts = [t.intro];
  for (const l of lines) {
    if (byLine[l].length === 0) continue;
    parts.push(t.heading?.(l) ?? `**${l}**`, `| ${t.header.join(" | ")} |`, `|${t.header.map(() => "---").join("|")}|`, ...byLine[l].map((o) => `| ${t.row(o).join(" | ")} |`));
  }
  if (t.note) parts.push(t.note);
  return parts.join("\n");
}
