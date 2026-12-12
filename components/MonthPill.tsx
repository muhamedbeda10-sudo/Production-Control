// An order's plan month on its tracker row, and a BOM group's (Beda 09-12 17:08: one list, every row shows its month),
// shown only for a month older than the newest one listed (Beda 12-12, #452: the same "Dec 26" on every row said nothing).
import { monthLabelSortKey } from "@/lib/domain/dates";
import { firstPlanMonth } from "@/lib/domain/sheetOrder";
import { Badge } from "@/components/Badge";

/** The plan month a tracker row is grouped under: the plan that first brought it ("" when none). */
export const planMonthOf = (r: { months: readonly string[] }) => firstPlanMonth({ months: r.months }) ?? "";

/** "December 2026" → "Dec 26". */
function short(month: string): string {
  const [name, year] = month.split(" ");
  return monthLabelSortKey(month) < 0 || !name ? month : `${name.slice(0, 3)}${year ? ` ${year.slice(-2)}` : ""}`;
}

/** The first of `months` (planMonthOf), its title naming every month the order was carried in; none when it is
 *  `current`, the newest plan month listed. */
export function MonthPill({ months, current }: { months: readonly string[]; current: string }) {
  const month = firstPlanMonth({ months });
  if (!month || month === current) return null;
  return <Badge title={`Plan month: ${months.join(" · ")}`}>{short(month)}</Badge>;
}
