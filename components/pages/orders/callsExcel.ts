import { downloadXlsx } from "@/components/downloadXlsx";
import { LINE_NAME } from "@/lib/domain/lines";
import type { CallRow, Calls } from "@/lib/domain/orderCalls";

// The Excel file of Orders' first page, loaded with its press (docs/performance.md 3).

export const callsExcel = (calls: Calls, day: string) => downloadXlsx(excelRows(calls), `Orders to push ${day}`, "Orders");

/** Every open order in the page's groups, for Excel. */
function excelRows(calls: Calls): Record<string, string | number>[] {
  const line = (group: string) => (r: CallRow): Record<string, string | number> => ({
    Group: group, Order: r.mo, BoM: r.bom, Line: LINE_NAME[r.line], Type: r.type, Customer: r.customer, SOI: r.soi, "Plan months": r.months.join(", "), Required: r.required, Left: r.left,
    Due: r.due ?? "", "Days late": r.daysLate ?? "", Expected: r.expected ?? "", "What holds it": r.holds, "Why late": r.reason ?? "", "Recovery plan": r.recovery,
  });
  return [...calls.late.flatMap((g) => g.rows.map(line(g.title))), ...calls.soon.map(line("Will be late")), ...calls.rest.map(line("Not late"))];
}
