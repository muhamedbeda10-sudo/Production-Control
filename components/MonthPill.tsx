// An order's plan month on its tracker row, and a BOM group's (Beda 09-12 17:08: one list, every row shows its month).
import { monthLabelSortKey } from "@/lib/domain/dates";

/** The plan month a tracker row is grouped under: the first plan that brought it ("" when none). */
export const planMonthOf = (r: { months: readonly string[] }) => r.months[0] ?? "";

/** "December 2026" → "Dec 26". */
function short(month: string): string {
  const [name, year] = month.split(" ");
  return monthLabelSortKey(month) < 0 || !name ? month : `${name.slice(0, 3)}${year ? ` ${year.slice(-2)}` : ""}`;
}

export function MonthPill({ month, all }: { month: string | undefined; all?: readonly string[] }) {
  if (!month) return null;
  return <span className="pill pill-muted whitespace-nowrap" title={`Plan month: ${(all?.length ? all : [month]).join(" · ")}`}>{short(month)}</span>;
}
