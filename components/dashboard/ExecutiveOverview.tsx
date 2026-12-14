import Link from "next/link";
import { TableFrame } from "@/components/DataTable";
import { formatDate, formatPercent, formatQty } from "@/lib/domain/format";
import { LINE_LABEL } from "@/lib/domain/lines";
import { engineAssemblyReadiness, engineDelivery } from "@/lib/server/tracking";
import { userMessage } from "@/lib/server/errors";

// The Dashboard's Executive overview (brief phase 5, part 13): one row per line with the four readings, display only;
// every figure from lib/tracking/deliveryKpis.ts over the engine's run as of today (definitions: docs/kpi-dictionary.md).

const HOW = {
  onTime: "Σ min(quantity due, units painted or delivered (MTR) by its oven day, as the weekly sheet's delay rule reads it) ÷ Σ quantity due, over the weekly sheets' component oven days this month before today (the first sheet that dated it); each line capped on its own, receipts fill the oldest day first. Any MTR line (Ready or Done) counts; the Core has neither stage (unassessed). LV / MB record no receipt: Not available.",
  overdue: "Open units of the Delayed orders (past their due day), with the oldest due day.",
  atRisk: "Open units of the orders due in the next 3 working days that the line's pace finishes after it; beside it the open units no due day or target lets the app judge.",
  kits: "Σ min(balance due, kits made and not yet transferred) ÷ Σ balance due, orders due today to the end of the 3 working days; each kit counted once.",
};

export async function ExecutiveOverview({ reportDay, month }: { reportDay: string; month: string | null }) {
  const [d, ready] = await Promise.all([
    engineDelivery().catch((e: unknown) => { userMessage(e, "work out the executive overview"); return null; }),
    engineAssemblyReadiness().catch(() => null),
  ]);
  if (!d) return null;
  const blockerOf = (line: keyof typeof LINE_LABEL) => {
    const o = ready?.byLine[line].find((r) => r.blocker);
    return o?.blocker ? { text: `${o.mo}: ${o.blocker.component} at ${o.blocker.stage}`, href: o.href } : null;
  };
  return (
    <TableFrame card enlarge={false}>
      <table className="erp-table grid-lines w-full border-collapse">
        <caption className="sr-only">Executive overview per line as of {formatDate(d.asOf)}</caption>
        <thead>
          <tr>
            <th scope="col">Line</th>
            <th scope="col" title={HOW.onTime}>On-time to plan <span className="font-normal text-muted">· month to date</span></th>
            <th scope="col" title={HOW.overdue}>Overdue</th>
            <th scope="col" title={HOW.atRisk}>At risk <span className="font-normal text-muted">· to {formatDate(d.riskTo)}</span></th>
            <th scope="col" title={HOW.kits}>Kits ready <span className="font-normal text-muted">· due to {formatDate(d.riskTo)}</span></th>
            <th scope="col">Top blocker</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l) => {
            const b = blockerOf(l.line);
            const overdue = <><b className="text-bad-fg">{formatQty(l.overdue.qty)}</b> <span className="text-xs text-muted">{l.overdue.mos} MOs · oldest {formatDate(l.overdue.oldestDue)}</span></>;
            // An all-lines, live risk figure must never open a historical or month-limited list.
            const canDrill = reportDay === d.asOf && !month;
            return (
              <tr key={l.line}>
                <th scope="row" className="font-semibold">{LINE_LABEL[l.line]}</th>
                <td className="tabnum">
                  {!l.onTime ? <span className="text-muted" title="This line records no receipt (no MTR)">Not available</span>
                    : l.onTime.pct === null ? <span className="text-muted">Nothing due</span>
                    : <><b>{formatPercent(l.onTime.pct)}</b> <span className="text-xs text-muted">{formatQty(l.onTime.onTime)} of {formatQty(l.onTime.qtyDue)} · {l.onTime.covered} of {l.onTime.lines} oven-day lines in full</span></>}
                </td>
                <td className="tabnum">
                  {!l.overdue.mos ? "0" : canDrill
                    ? <Link prefetch={false} href={`/dashboard?day=${reportDay}&lineOf=${l.line}&status=Delayed#orders`}>{overdue}</Link>
                    : overdue}
                </td>
                <td className="tabnum">
                  <b>{formatQty(l.atRisk.qty)}</b> <span className="text-xs text-muted">{l.atRisk.mos} MOs{l.atRisk.unassessed ? ` · ${formatQty(l.atRisk.unassessed)} unassessed` : ""}</span>
                </td>
                <td className="tabnum">
                  {l.kits.pct === null ? <span className="text-muted">Nothing due</span>
                    : <><b>{formatPercent(l.kits.pct)}</b> <span className="text-xs text-muted">{formatQty(l.kits.ready)} of {formatQty(l.kits.need)}</span></>}
                </td>
                <td className="text-xs">{b ? <Link prefetch={false} href={b.href}>{b.text}</Link> : <span className="text-muted">—</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableFrame>
  );
}
