"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { Button, Chart, DataTable, DateRange, Empty, Link, Notice, Status, type Column, type Series } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { setCloseoutStatus } from "@/app/handover/actions";
import { downloadXlsx } from "@/components/downloadXlsx";
import { OrderName, orderWords } from "@/components/pages/OrderName";
import { useGo } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { CLOSEOUT_OPEN_STATUS } from "@/lib/domain/closeout";
import { CLOSED_BASES, CLOSED_BASIS_LABEL, OTHER_SERIES, type ClosedDashboardData, type ClosedProductTotal } from "@/lib/domain/closeoutStats";
import { formatDate, formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, resolveLine, type ProductLine } from "@/lib/domain/lines";
import { handoverHref, traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { ClosedRowView } from "@/lib/server/closeout";
import { CLOSED_HOW } from "@/lib/tracking/closingFeed";
import { HandoverViews, type ViewProps } from "./HandoverViews";
import { Strip } from "@/components/pages/strip/Strip";
import { OrdersTabs } from "@/components/pages/orders/OrdersTabs";
import { Choice } from "@/components/pages/strip/Choice";

const NONE = "–", HUES = 6, plain = { filterable: false } as const;
type Day = ClosedDashboardData["days"][number];
const more = (a: number, b: number) => (a === b ? "0" : `${a > b ? "+" : "−"}${formatFigure(Math.abs(a - b))}`);

/** Handover, Closed on the ERP: the log's rows marked closed, by component against the days just before, by day, and one
 *  by one, where a row closed by mistake is opened again. */
export function ClosedView({ data, rows, d, can, counts, mtr }: ViewProps & { data: ClosedDashboardData; rows: ClosedRowView[]; d: PageDay; can: Record<ProductLine, boolean> }) {
  const router = useRouter(), [pending, start] = useTransition(), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), { printing } = usePrinting();
  const reopen = (r: ClosedRowView) => start(async () => {
    const fd = new FormData();
    fd.set("ids", String(r.id)); fd.set("status", CLOSEOUT_OPEN_STATUS);
    const got = await setCloseoutStatus(fd).catch(() => ({ ok: false as const, error: "The answer did not come back: refresh the page to see whether it was opened." }));
    setMsg(got.ok ? { ok: true, text: `${r.closeoutMo || r.product}, ${formatFigure(r.qty)} ${r.qty === 1 ? "piece" : "pieces"}: open again, on the closing log.` } : { ok: false, text: got.error });
    if (got.ok) router.refresh();
  });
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
  const one: Column<ClosedRowView>[] = [
    { id: "mo", header: "BoM", value: (r) => orderWords(r.bom, r.mo ?? ""), width: 190, pinned: true, cell: (r) => (r.mo || r.bom ? <OrderName bom={r.bom} mo={r.mo ?? "No order named"} href={r.mo ? dayHref(traceHref({ mo: r.mo, line: resolveLine(r.line) }), d) : undefined} /> : <span className="hd-muted">No order named</span>) },
    { id: "product", header: "Component", value: (r) => r.product, width: 150 },
    { id: "qty", header: "Pieces", value: (r) => r.qty, kind: "number", width: 95, total: "sum", cell: (r) => <b>{formatFigure(r.qty)}</b> },
    { id: "number", header: "ERP number", value: (r) => r.closeoutMo || null, width: 175, cell: (r) => r.closeoutMo || <Status tone="warning">None typed</Status> },
    { id: "day", header: basis === "logged" ? "Logged" : "Closed", value: (r) => r.dayISO, kind: "date", width: 110, cell: (r) => formatDayShort(r.dayISO) },
    { id: "line", header: "Line", value: (r) => LINE_NAME[resolveLine(r.line)], width: 125 },
    { id: "soi", header: "SOI", value: (r) => r.soi, width: 115 },
    { id: "again", header: "Put back", value: () => null, width: 140, ...plain, sortable: false, cell: (r) => (can[resolveLine(r.line)] ? <Button variant="quiet" icon={<RotateCcw size={16} aria-hidden />} disabled={pending} onClick={() => reopen(r)}>Open again</Button> : NONE) },
  ];
  const log = <Link href={dayHref(handoverHref("logged"), d)}>Open the closing log</Link>;
  return (
    <DataPage
      title="Closed on the ERP"
      strip={<><Strip label="Handover" views={<OrdersTabs here="handover" d={d} />} sub={<HandoverViews here="closed" counts={counts} mtr={mtr} />}
        filters={<>
          <DateRange label="From and to" value={all ? null : { from: period.fromISO!, to: period.toISO }} onChange={(p) => go(p ? { range: "custom", from: p.from, to: p.to } : { range: "all", from: "", to: "" })} />
          <Choice label="Each row counts on" all={`By ${CLOSED_BASIS_LABEL.closed.toLowerCase()}`} value={basis === "closed" ? "" : basis} onChange={(b) => go({ basis: b })} options={CLOSED_BASES.filter((b) => b !== "closed").map((b) => ({ value: b, label: `By ${CLOSED_BASIS_LABEL[b].toLowerCase()}` }))} />
        </>} on={(period.range === "30d" ? 0 : 1) + (basis === "closed" ? 0 : 1)} onClear={() => go({ range: "", from: "", to: "", basis: "" })} />{msg && <div className="new-says"><Notice tone={msg.ok ? "success" : "danger"}>{msg.text}</Notice></div>}</>}
      table={<div className="new-list new-plans">
        {!data.products.length ? <DataTable fill label="Closed on the ERP" noun={{ one: "row", other: "rows" }} columns={one} rows={[]} rowKey={(r) => String(r.id)} empty={<Empty title="Nothing was closed in these days" action={log} />} /> : <>
          <Chart kind="stacked" unit="pieces" title={basis === "logged" ? "Closed, by the day each was logged" : "Closed, day by day"} labels={data.days.map((x) => formatDayShort(x.dayISO))} series={series} />
          <DataTable name="handover-closed" label="Closed, by component" zoom={false} noun={{ one: "component", other: "components" }} columns={products} rows={data.products} rowKey={(p) => p.series}
            note={<>{CLOSED_HOW.counts}{prev && ` The days before: ${before}.`}</>} />
          <DataTable name="handover-closed-rows" label="Closed, row by row" noun={{ one: "row", other: "rows" }} phone="cards" columns={one} rows={rows} rowKey={(r) => String(r.id)} pageSize={printing ? 100000 : 25}
            onExport={(list) => void downloadXlsx(list.map((r) => ({ Order: r.mo ?? "", Component: r.product, Pieces: r.qty, "ERP number": r.closeoutMo, Closed: formatDate(r.dayISO), Logged: formatDate(r.loggedISO), Line: LINE_NAME[resolveLine(r.line)], SOI: r.soi ?? "" })), "Closed rows", "Closed")} />
          <DataTable name="handover-closed-days" label="Closed, by day" noun={{ one: "day", other: "days" }} columns={byDay} rows={days} rowKey={(x) => x.dayISO} pageSize={31}
            onExport={(list) => void downloadXlsx(list.map((x) => ({ Day: formatDate(x.dayISO), Closed: x.total, ...Object.fromEntries(data.series.map((s) => [s, x.byProduct[s] ?? 0])) })), "Closed on the ERP", "Closed")} />
        </>}
      </div>}
    />
  );
}
