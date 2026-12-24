"use client";

import { Chart, DataTable, DateRange, Empty, Link, PageBar, Segmented, Status, type Column, type Series } from "hadi-next";
import { DataPage } from "hadi-next/templates";
import { downloadXlsx } from "@/components/ExportButton";
import { useGo } from "@/components/new/useAddress";
import { CLOSED_BASES, CLOSED_BASIS_LABEL, OTHER_SERIES, type ClosedDashboardData, type ClosedProductTotal } from "@/lib/domain/closeoutStats";
import { formatDate, formatDayShort, formatFigure } from "@/lib/domain/format";
import { newHref } from "@/lib/domain/newPages";
import { CLOSED_HOW } from "@/lib/tracking/closingFeed";
import { HandoverViews, type ViewProps } from "./HandoverViews";

const NONE = "–", HUES = 6, plain = { filterable: false } as const;
type Day = ClosedDashboardData["days"][number];
const more = (a: number, b: number) => (a === b ? "0" : `${a > b ? "+" : "−"}${formatFigure(Math.abs(a - b))}`);

/** Handover, Closed on the ERP: the log's rows marked closed, by component against the days just before, and by day. */
export function ClosedView({ data, counts, mtr }: ViewProps & { data: ClosedDashboardData }) {
  const go = useGo(), { period, prev, basis } = data, all = period.fromISO === null, days = [...data.days].reverse();
  const before = prev ? `${formatDayShort(prev.fromISO)} to ${formatDayShort(prev.toISO)}` : "", perDay = (n: number) => (data.days.length ? Math.round((n / data.days.length) * 10) / 10 : 0);
  // a chart tells six colours apart: the biggest keep theirs, the rest stand together
  const big = [...data.products].sort((a, b) => b.qty - a.qty).filter((p) => p.qty > 0 && p.series !== OTHER_SERIES).slice(0, data.series.length > HUES ? HUES - 1 : HUES).map((p) => p.series);
  const shown = data.series.filter((s) => big.includes(s)), rest = data.series.filter((s) => !big.includes(s)), sum = (x: Day, of: string[]) => of.reduce((n, s) => n + (x.byProduct[s] ?? 0), 0);
  const series: Series[] = [...shown.map((s) => ({ name: s, values: data.days.map((x) => x.byProduct[s] ?? 0) })), ...(data.days.some((x) => sum(x, rest) > 0) ? [{ name: OTHER_SERIES, values: data.days.map((x) => sum(x, rest)) }] : [])];
  const products: Column<ClosedProductTotal>[] = [
    { id: "product", header: "Component", value: (p) => p.series, width: 190, pinned: true, ...plain, cell: (p) => <b>{p.series}</b> },
    { id: "qty", header: "Closed", value: (p) => p.qty, kind: "number", width: 100, total: "sum", ...plain, cell: (p) => <b>{formatFigure(p.qty)}</b> },
    { id: "rows", header: "Rows", value: (p) => p.rows, kind: "number", width: 85, total: "sum", ...plain },
    { id: "avg", header: "A day", value: (p) => perDay(p.qty), kind: "number", width: 90, ...plain },
    ...(prev ? [
      { id: "prev", header: "The days before", value: (p: ClosedProductTotal) => p.prevQty, kind: "number" as const, width: 135, total: "sum" as const, ...plain },
      { id: "change", header: "Change", value: (p: ClosedProductTotal) => p.qty - (p.prevQty ?? 0), kind: "number" as const, width: 110, ...plain, cell: (p: ClosedProductTotal) => (p.prevQty === p.qty ? NONE : <Status tone={p.qty > (p.prevQty ?? 0) ? "success" : "danger"}>{more(p.qty, p.prevQty ?? 0)}</Status>) },
    ] : []),
  ];
  const byDay: Column<Day>[] = [
    { id: "day", header: "Day", value: (x) => x.dayISO, kind: "date", width: 120, pinned: true, ...plain, cell: (x) => formatDayShort(x.dayISO) },
    { id: "total", header: "Closed", value: (x) => x.total, kind: "number", width: 95, total: "sum", ...plain, cell: (x) => (x.total ? <b>{formatFigure(x.total)}</b> : NONE) },
    ...data.series.map((s): Column<Day> => ({ id: s, header: s, value: (x) => x.byProduct[s] ?? 0, kind: "number", width: 115, total: "sum", ...plain, cell: (x) => (x.byProduct[s] ? formatFigure(x.byProduct[s]) : NONE) })),
  ];
  const log = <Link href={`${newHref("/handover")}?step=logged`}>Open the closing log</Link>;
  return (
    <DataPage
      title="Closed on the ERP"
      strip={<div className="new-bar new-wide"><PageBar label="Handover: views and days" views={<HandoverViews here="closed" counts={counts} mtr={mtr} />} on={(period.range === "30d" ? 0 : 1) + (basis === "closed" ? 0 : 1)}
        filters={<div className="new-picks">
          <DateRange label="From and to" value={all ? null : { from: period.fromISO!, to: period.toISO }} onChange={(p) => go(p ? { range: "custom", from: p.from, to: p.to } : { range: "all", from: "", to: "" })} />
          <Segmented label="Each row counts on" value={basis} onChange={(b) => go({ basis: b === "closed" ? "" : b })} options={CLOSED_BASES.map((b) => ({ value: b, label: CLOSED_BASIS_LABEL[b] }))} />
        </div>} /></div>}
      table={<div className="new-list new-plans">
        {!data.products.length ? <Empty title="Nothing was closed in these days" action={log} /> : <>
          <DataTable name="handover-closed" label="Closed, by component" zoom={false} noun={{ one: "component", other: "components" }} columns={products} rows={data.products} rowKey={(p) => p.series}
            note={<>{CLOSED_HOW.counts}{prev && ` The days before: ${before}.`}</>} />
          <Chart kind="stacked" unit="pieces" title={basis === "logged" ? "Closed, by the day each was logged" : "Closed, day by day"} labels={data.days.map((x) => formatDayShort(x.dayISO))} series={series} />
          <DataTable name="handover-closed-days" label="Closed, by day" noun={{ one: "day", other: "days" }} columns={byDay} rows={days} rowKey={(x) => x.dayISO} pageSize={31}
            onExport={(list) => void downloadXlsx(list.map((x) => ({ Day: formatDate(x.dayISO), Closed: x.total, ...Object.fromEntries(data.series.map((s) => [s, x.byProduct[s] ?? 0])) })), "Closed on the ERP", "Closed")} />
        </>}
      </div>}
    />
  );
}
