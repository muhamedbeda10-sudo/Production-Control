// How a table's column lines up (Beda 15-12, #861): text to the left, figures to the right so they compare down the
// column, a status or a short mark in the middle. Read off the cells themselves, so every table of the app follows it
// without each screen typing a class: components/TableAlign marks the columns with what this decides.

export type CellKind = "blank" | "num" | "mark" | "text";
export type ColumnKind = "num" | "mid" | "text";

/** A figure as the app prints it: 1,234 · 12.5 · −3 · 45% · 12 h · 3 / 8 · 1,200 pcs. */
const FIGURE = /^[-−+]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?\s*(%|h|kg|pcs|m|mm|t|units?)?(\s*\/\s*[-−+]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?)?$/i;
/** Whole units and the pieces beside them, a figure too (#1254): 21 units + 54 pcs. */
const isFigure = (t: string) => FIGURE.test(t) || (t.includes(" + ") && t.split(" + ").every((x) => FIGURE.test(x)));
/** What stands for no value. */
const BLANK = /^(|—|–|-|·|n\/a)$/i;

/** One cell's kind, from its text and whether it is a status (a badge alone). */
export function cellKind(text: string, badge = false): CellKind {
  const t = text.replace(/\s+/g, " ").trim();
  if (BLANK.test(t)) return "blank";
  if (isFigure(t)) return "num";
  if (badge || t.length <= 3) return "mark";
  return "text";
}

/** A column's kind from its cells: figures when every filled cell is one, the middle when every one is a status or
 *  a short mark (Yes, TR, ✓), else text. A column with nothing filled stays text. */
export function columnKind(cells: readonly CellKind[]): ColumnKind {
  const filled = cells.filter((k) => k !== "blank");
  if (filled.length === 0) return "text";
  if (filled.every((k) => k === "num")) return "num";
  if (filled.every((k) => k === "mark" || k === "num")) return "mid";
  return "text";
}
