"use client";

import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line, Tooltip, XAxis, YAxis } from "recharts";
import { ResponsiveContainer } from "@/components/charts/zoom";
import { ChartCard, Legend, TipBox, fmt } from "@/components/charts/kit";
import { PlotText } from "@/components/charts/labels";
import { useSavedFilter } from "@/components/FilterControls";
import { formatDate, formatDayShort } from "@/lib/domain/format";
import { NO_REASON } from "@/lib/tracking/managementReport";
import type { TrendLine, TrendPoint } from "@/lib/tracking/dashboardTrend";

// The Dashboard's charts (#782), apart from the page so Recharts loads only when they draw (components/LazyCharts.tsx).
// Display only: every figure is lib/tracking/dashboardTrend.ts' or the Management report's. Each chart carries its
// figures as a table under it (ChartCard), the text a screen reader and a printout read.

type LabelProps = { x?: number | string; y?: number | string; width?: number | string; value?: unknown };
const LINE_FILL = { TR: "var(--line-tr)", LV: "var(--line-lv)", MB: "var(--line-mb)" } as const;
const TARGET_INK = "var(--foreground)";

/** A signed difference in units: "+3", "−5", "0". */
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : "0");
/** What a day says under its date: the difference to the target, or why there is no bar. */
const dayNote = (p: TrendPoint) => (p.state === "off" ? "Off" : p.state === "unrecorded" ? "No paper" : p.diff === null ? "" : signed(p.diff));
/** The Log of the line's papers on the day: the rows behind the bar (Beda 14-12 card). */
const logHref = (line: TrendLine["line"], day: string) => `/log?${new URLSearchParams({ day, lineOf: line })}`;

/** The units made on the bar's cap (0 too: a recorded zero is a zero, never an unrecorded day). */
function CapLabel(p: LabelProps) {
  if (typeof p.value !== "number") return null;
  return <PlotText x={Number(p.x) + Number(p.width ?? 0) / 2} y={Number(p.y)} dy={-5} textAnchor="middle" fontWeight={700}>{fmt(p.value)}</PlotText>;
}

/** One line's last 7 days: units made a day (bars), the day's target (a dashed step), and under each date the difference in
 *  units, Off or No paper. A day with papers opens them on the Log. */
export function LineTrendChart({ trend }: { trend: TrendLine }) {
  const router = useRouter();
  const rows = trend.points.map((p) => ({ ...p, label: formatDayShort(p.day), note: dayNote(p) }));
  const open = (p: TrendPoint | undefined) => { if (p && p.state !== "unrecorded" && p.made !== null) router.push(logHref(trend.line, p.day)); };
  const tick = ({ x, y, payload, index }: { x?: number | string; y?: number | string; payload?: { value?: string }; index?: number }) => {
    const p = rows[index ?? -1];
    const link = p && p.state === "made";
    const tone = !p ? "" : p.state === "unrecorded" ? "var(--warn-fg)" : p.diff !== null && p.diff < 0 ? "var(--bad-fg)" : p.diff !== null && p.diff > 0 ? "var(--ok-fg)" : "var(--muted)";
    return (
      <g transform={`translate(${Number(x)},${Number(y)})`} role={link ? "link" : undefined} tabIndex={link ? 0 : undefined}
        aria-label={link ? `${trend.name} papers of ${formatDate(p.day)}` : undefined} className={link ? "cursor-pointer" : undefined}
        onClick={() => open(p)} onKeyDown={(e) => { if (e.key === "Enter") open(p); }}>
        <PlotText y={10} textAnchor="middle" fontSize={11}>{payload?.value}</PlotText>
        {p?.note && <PlotText y={24} textAnchor="middle" fontSize={11} fontWeight={700} fill={tone}>{p.note}</PlotText>}
      </g>
    );
  };
  const about = "Whole units made each day (the engine's Made, whole day), the line's daily management target (Factory settings › Line targets) and the difference in units. A working day with no paper of the line is left empty (No paper), never a 0; a recorded 0 is a 0; Off = the plant's day off. Tap a day for its papers on the Log.";
  const table = trend.points.map((p) => ({
    Day: formatDate(p.day), "Units made": p.state === "made" ? p.made ?? "" : p.state === "off" ? "Off" : "No paper",
    Target: p.target ?? "", Difference: p.diff === null ? "" : signed(p.diff),
  }));
  const sub = trend.recorded
    ? `${fmt(trend.made)} units on ${trend.recorded} recorded day${trend.recorded === 1 ? "" : "s"}${!trend.vsTarget ? " · no target set" : ` · ${signed(trend.vsTarget.diff)} vs target (${fmt(trend.vsTarget.made)} of ${fmt(trend.vsTarget.target)} on the days with a target)`}${trend.unrecorded ? ` · ${trend.unrecorded} day${trend.unrecorded === 1 ? "" : "s"} with no paper` : ""}`
    : "No paper of this line in the 7 days";
  return (
    <ChartCard title={trend.name} sub={sub} about={about} data={table} table>
      <Legend items={[{ label: "Units made", color: LINE_FILL[trend.line] }, { label: "Daily target", color: TARGET_INK, line: true }]} />
      <div className="h-[230px] mt-2">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 18, right: 6, left: -10, bottom: 0 }} barCategoryGap="24%">
            <CartesianGrid vertical={false} />
            <XAxis dataKey="label" tickLine={false} interval={0} height={36} tick={tick} />
            <YAxis tick={{ fontSize: 11 }} axisLine={false} tickLine={false} width={40} allowDecimals={false} />
            <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
              if (!p) return null;
              if (p.state !== "made") return <TipBox title={formatDate(p.day)} rows={[{ label: p.state === "off" ? "Day off" : "No paper of this line", value: "—" }]} />;
              return <TipBox title={formatDate(p.day)} rows={[
                { label: "Units made", value: fmt(p.made ?? 0), color: LINE_FILL[trend.line] },
                { label: "Daily target", value: p.target === null ? "none" : fmt(p.target), color: TARGET_INK, line: true },
                ...(p.diff === null ? [] : [{ label: "Difference", value: `${signed(p.diff)} units` }]),
              ]} />;
            }} />
            <Bar dataKey="made" fill={LINE_FILL[trend.line]} maxBarSize={34} isAnimationActive={false} className="cursor-pointer"
              onClick={(d: { payload?: TrendPoint }) => open(d.payload)}>
              <LabelList dataKey="made" content={CapLabel} />
            </Bar>
            <Line dataKey="target" type="step" stroke={TARGET_INK} strokeDasharray="4 3" strokeWidth={1.5} dot={false} connectNulls={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

/** The delayed MOs by delay reason, most first; "No reason recorded" its own bar. A tap filters the orders table to
 *  them (the address's reason filter, so Back undoes it). */
export function DelayReasonsChart({ reasons, total }: { reasons: readonly { reason: string; count: number }[]; total: number }) {
  const [picked, setReason] = useSavedFilter("mgmt.reason");
  const [, setStatus] = useSavedFilter("mgmt.status");
  const rows = reasons.map((r) => ({ ...r, color: r.reason === NO_REASON ? "var(--warn-fg)" : "var(--viz-1)" }));
  const pick = (reason: string | undefined) => {
    if (!reason) return;
    setReason(reason === picked ? "" : reason);
    if (reason !== picked) setStatus("Delayed"); // a reason is a delayed MO's: no other status filter may hide them
    document.getElementById("orders")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const nameWidth = Math.min(150, 16 + Math.max(8, ...rows.map((r) => r.reason.length)) * 6.6);
  const about = "The report day's delayed MOs of the three lines, counted by the reason typed on their delay note; an MO with no note is counted under No reason recorded. Tap a bar to list its MOs in the orders table; tap it again to clear.";
  return (
    <ChartCard title="Why orders are late" sub={`${fmt(total)} delayed MO${total === 1 ? "" : "s"} · whole day · tap a reason for its MOs`} about={about}
      data={rows.map((r) => ({ Reason: r.reason, "Delayed MOs": r.count }))} table>
      {rows.length === 0 ? <p className="text-sm text-muted">No delayed MO on this day.</p> : (
        <div style={{ height: 24 + rows.length * 38 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 30, left: 0, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
              <YAxis type="category" dataKey="reason" tick={{ fontSize: 11 }} tickLine={false} width={nameWidth} interval={0} />
              <Tooltip cursor={{ fill: "var(--surface-2)" }} content={({ active, payload }) => {
                const p = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
                return p ? <TipBox title={p.reason} rows={[{ label: "Delayed MOs", value: fmt(p.count), color: p.color }]} /> : null;
              }} />
              <Bar dataKey="count" maxBarSize={22} radius={[0, 3, 3, 0]} isAnimationActive={false} className="cursor-pointer"
                onClick={(d: { payload?: { reason?: string } }) => pick(d.payload?.reason)}>
                {rows.map((r) => <Cell key={r.reason} fill={r.color} fillOpacity={picked && picked !== r.reason ? 0.35 : 1} />)}
                <LabelList dataKey="count" position="right" className="tabnum" fontSize={11} fontWeight={700} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}
