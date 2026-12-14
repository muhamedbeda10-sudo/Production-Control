import { TableFrame } from "@/components/DataTable";
import { formatDate, formatNumber, formatPercent, formatQty } from "@/lib/domain/format";
import { LINE_LABEL, PRODUCT_LINES } from "@/lib/domain/lines";
import { kpiRows, stopsText, type KpiPeriod, type KpiRow } from "@/lib/tracking/kpis";

// The production KPIs of the week and the month to the report day (#628 phase 3, ADR 0089): display only, every figure
// from lib/tracking/kpis.ts, the same as the management Excel file's KPIs sheet.

const cell = (v: number | string | null, f: KpiRow["format"]) =>
  typeof v === "string" ? v : f === "percent" ? formatPercent(v) : f === "decimal" ? formatNumber(v, 1) : formatQty(v);

export function KpiTable({ periods }: { periods: readonly KpiPeriod[] }) {
  const rows = periods.map(kpiRows);
  return (
    <section className="space-y-2" aria-labelledby="mgmt-kpis">
      <h2 id="mgmt-kpis" className="text-sm font-bold">Production KPIs</h2>
      <TableFrame card enlarge={false}>
        <table className="erp-table grid-lines w-full border-collapse">
          <caption className="sr-only">Production KPIs per line, week and month to date</caption>
          <thead>
            <tr>
              <th scope="col" rowSpan={2}>KPI</th>
              {periods.map((p) => (
                <th key={p.kind} scope="colgroup" colSpan={PRODUCT_LINES.length} title={p.asOf ? `Figures as of ${formatDate(p.asOf)}${p.countedFrom ? `, units counted from ${formatDate(p.countedFrom)}` : ""}` : "No recorded day in the period"}>
                  {p.kind === "week" ? "Week" : "Month"} {formatDate(p.from)} – {formatDate(p.to)} <span className="font-normal text-muted">· {p.workingDays} working days</span>
                </th>
              ))}
            </tr>
            <tr>
              {periods.flatMap((p) => PRODUCT_LINES.map((l) => <th key={`${p.kind}-${l}`} scope="col">{LINE_LABEL[l]}</th>))}
            </tr>
          </thead>
          <tbody>
            {rows[0]?.map((r, i) => (
              <tr key={r.kpi}>
                <th scope="row" className="text-start font-semibold" title={r.how}>{r.kpi}</th>
                {rows.flatMap((pr, j) => PRODUCT_LINES.map((l) => <td key={`${j}-${l}`} className="tabnum">{cell(pr[i].values[l], pr[i].format)}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableFrame>
      <ul className="text-xs text-muted text-center space-y-0.5">
        {periods.map((p) => <li key={p.kind}>{p.kind === "week" ? "Week" : "Month"}: {stopsText(p)}</li>)}
        <li>Hover a KPI for how it is counted. Line targets are set on Planning library › Factory settings.</li>
      </ul>
    </section>
  );
}
