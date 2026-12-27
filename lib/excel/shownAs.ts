import { isoOf } from "@/lib/domain/dates";
import { formatNumber } from "@/lib/domain/format";
import { formatValue } from "@/lib/domain/reports/template";

/** A cell's value as Excel shows it by its number format: a day, a share, or a number with its places and its unit. */
export function shownAs(v: unknown, format: string): string {
  if (typeof v !== "number") return String(v ?? "");
  // the part for a zero, such as "–", and the bracketed colours are no part of the unit
  const [plus, , zero] = format.split(";"), one = (plus ?? "").replace(/\[[^\]]*\]/g, "");
  if (v === 0 && zero !== undefined) { const said = /"([^"]*)"/.exec(zero)?.[1]; if (said && !/[0#]/.test(zero)) return said; }
  if (/[dmy]{3}/.test(one)) return formatValue(isoOf(v), "day");
  if (one.includes("%")) return formatValue(v, "pct");
  return `${formatNumber(v, /\.00/.test(one) ? 2 : /\.0/.test(one) ? 1 : 0)}${/"([^"]*)"/.exec(one)?.[1] ?? ""}`;
}
