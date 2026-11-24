"use client";

import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from "recharts";
import { ResponsiveContainer } from "@/components/charts/zoom";
import { Legend, TipBox, fmt } from "@/components/charts/kit";
import { PlotText } from "@/components/charts/labels";
import { productColor } from "@/lib/domain/productColors";
import { formatDayShort } from "@/lib/domain/format";
import type { ClosedDashboardData } from "@/lib/domain/closeoutStats";

// The Closed dashboard's charts, apart from the page so Recharts loads only
// when a chart draws (LazyCharts) — the tiles paint first. Every product
// wears its one colour from the app's product map, the same as on the
// Plan Tracker.

type LabelProps = { x?: number | string; y?: number | string; width?: number | string; value?: unknown };

/** The figure on a bar's cap — left off a column too narrow to carry it
 *  (a long period on a phone); the hover still reads it. */
function CapLabel(p: LabelProps) {
  const v = Number(p.value ?? 0);
  if (!v || Number(p.width ?? 0) < 14) return null;
  return <PlotText x={Number(p.x) + Number(p.width ?? 0) / 2} y={Number(p.y)} dy={-5} textAnchor="middle" fontWeight={700}>{fmt(v)}</PlotText>;
}

/** The quantity closed each day, stacked by product, the day's total on its cap. */
export function ClosedPerDayChart({ data }: { data: ClosedDashboardData }) {
  const rows = data.days.map((d) => ({ day: d.dayISO, label: formatDayShort(d.dayISO), total: d.total, rows: d.rows, ...d.byProduct }));
  const series = data.series.filter((s) => data.days.some((d) => d.byProduct[s]));
  const last = series.at(-1);
  return (
    <div className="space-y-2">
      <Legend items={series.map((s) => ({ label: s, color: productColor(s) }))} />
      <div className="h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 18, right: 4, left: -4, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} interval="preserveStartEnd" minTickGap={14} />
            <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} width={44} allowDecimals={false} />
            <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
              if (!p) return null;
              const own = p as unknown as Record<string, number>;
              return <TipBox title={`${p.label} · ${fmt(p.total)} pcs`} rows={series.filter((s) => own[s]).map((s) => ({ label: s, value: fmt(own[s]), color: productColor(s) }))} />;
            }} />
            {series.map((s) => (
              <Bar key={s} dataKey={s} stackId="day" fill={productColor(s)} maxBarSize={38} isAnimationActive={false}>
                {s === last && <LabelList dataKey="total" content={CapLabel} />}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** The figure at a horizontal bar's end. */
function EndLabel(p: LabelProps & { height?: number | string }) {
  const v = Number(p.value ?? 0);
  if (!v) return null;
  return <PlotText x={Number(p.x) + Number(p.width ?? 0)} y={Number(p.y) + Number(p.height ?? 0) / 2} dx={5} dominantBaseline="central" fontWeight={700}>{fmt(v)}</PlotText>;
}

/** Each product's quantity closed: this period beside the days just before —
 *  bars lying down, so every product's name reads whole on a phone too. */
export function ClosedVsPreviousChart({ data }: { data: ClosedDashboardData }) {
  const rows = data.products.map((p) => ({ series: p.series, qty: p.qty, prevQty: p.prevQty ?? 0, color: productColor(p.series) }));
  const prevColor = "var(--viz-other)";
  const nameWidth = Math.min(130, 16 + Math.max(...rows.map((r) => r.series.length)) * 7);
  return (
    <div className="space-y-2">
      <Legend items={[{ label: "This period", color: "var(--foreground)" }, { label: "Days before", color: prevColor }]} />
      <div style={{ height: 36 + rows.length * 46 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 36, left: 0, bottom: 0 }} barCategoryGap="18%" barGap={2}>
            <CartesianGrid horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
            <YAxis type="category" dataKey="series" tick={{ fontSize: 11 }} tickLine={false} width={nameWidth} interval={0} />
            <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
              return p ? <TipBox title={p.series} rows={[
                { label: "This period", value: `${fmt(p.qty)} pcs`, color: p.color },
                { label: "Days before", value: `${fmt(p.prevQty)} pcs`, color: prevColor },
              ]} /> : null;
            }} />
            <Bar dataKey="qty" name="This period" maxBarSize={18} isAnimationActive={false}
              shape={(props: { x?: number; y?: number; width?: number; height?: number; payload?: { color: string } }) => (
                <rect x={props.x} y={props.y} width={Math.max(0, props.width ?? 0)} height={props.height} rx={3} fill={props.payload?.color} />
              )}>
              <LabelList dataKey="qty" content={EndLabel} />
            </Bar>
            <Bar dataKey="prevQty" name="Days before" fill={prevColor} fillOpacity={0.55} maxBarSize={18} radius={[0, 3, 3, 0]} isAnimationActive={false}>
              <LabelList dataKey="prevQty" content={EndLabel} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
