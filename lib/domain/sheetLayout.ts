// How the assistant lays a sheet's rows out in its Excel file, past the
// screen's own columns: only some of the columns, in the order asked for
// (columns), the rows kept only where some columns are filled
// (nonBlank), one sheet per value of a column (splitBy) — a sheet per
// thickness — and a Total row closing each sheet over the columns asked for
// (totals). Pure: the rows in, the sheets out, or why not.

export type LayoutCell = string | number;
export type LayoutRow = Record<string, LayoutCell>;

/** The label a Total row carries, and a split sheet whose value is blank. */
export const TOTAL_LABEL = "Total";

/** A Total row: its first filled cell that is not a number reads Total — the
 *  label goes in the first column not summed, any summed one before it. The
 *  screens' own closing rows read the same (the Production sheet's). */
export function isTotalRow(row: readonly unknown[] | Readonly<Record<string, unknown>> | undefined): boolean {
  if (!row) return false;
  // a row an Export button hands over may carry anything: only its texts are labels
  const label = Object.values(row).find((v) => typeof v === "string" && v.trim() !== "" && cellNumber(v) === null);
  return typeof label === "string" && label.trim() === TOTAL_LABEL;
}

/** A cell as a number to add up: a number, or text that is one ("1,234.5").
 *  A comma counts only between thousands — "3,4" is not 34. */
export function cellNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  return /^-?(\d{1,3}(,\d{3})+(\.\d+)?|\d+\.?\d*|\.\d+)$/.test(t) ? Number(t.replace(/,/g, "")) : null;
}

/** Every column of the rows, in the order they first come. */
export function columnsOf(rows: readonly LayoutRow[]): string[] {
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) seen.add(k);
  return [...seen];
}

/** The columns of a sheet as the assistant names them — case and spaces
 *  aside — and the refusal of a name the sheet does not have, naming the
 *  ones it has. layoutSheets and the styling (sheetStyle.ts) alike. */
export function columnResolver(columns: readonly string[]): { resolve: (name: string) => string | undefined; unknown: (names: readonly string[]) => string | null } {
  const byKey = new Map(columns.map((c) => [c.trim().toLowerCase(), c]));
  const resolve = (name: string) => byKey.get(name.trim().toLowerCase());
  return {
    resolve,
    unknown: (names) => {
      const missing = [...new Set(names.filter((n) => !resolve(n)))];
      return missing.length > 0 ? `The sheet has no column ${missing.map((n) => `"${n}"`).join(", ")} — its columns are: ${columns.join(", ")}.` : null;
    },
  };
}
