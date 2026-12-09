// An order's plan month on its tracker row, and a BOM group's (Beda 09-12 17:08: one list, every row shows its month).
import { monthLabelSortKey } from "@/lib/domain/dates";
import { firstPlanMonth } from "@/lib/domain/sheetOrder";

/** The plan month a tracker row is grouped under: the plan that first brought it ("" when none). */
export const planMonthOf = (r: { months: readonly string[] }) => firstPlanMonth({ months: r.months }) ?? "";

/** "December 2026" → "Dec 26". */
function short(month: string): string {
  const [name, year] = month.split(" ");
  return monthLabelSortKey(month) < 0 || !name ? month : `${name.slice(0, 3)}${year ? ` ${year.slice(-2)}` : ""}`;
}

/** The first of `months` (planMonthOf), its title naming every month the order was carried in. */
export function MonthPill({ months }: { months: readonly string[] }) {
  const month = firstPlanMonth({ months });
  if (!month) return null;
  return <span className="pill pill-muted whitespace-nowrap" title={`Plan month: ${months.join(" · ")}`}>{short(month)}</span>;
}
