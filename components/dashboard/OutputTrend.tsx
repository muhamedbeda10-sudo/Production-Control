"use client";

import { useState } from "react";
import { formatDate, formatQty } from "@/lib/domain/format";
import { useHrefWith } from "@/components/useSetParam";
import { PRODUCT_LINES, LINE_LABEL, type ProductLine } from "@/lib/domain/lines";
import type { OutputPoint } from "@/lib/tracking/dashboardInsights";
import { useDashGo } from "./DashFrame";

export function OutputTrend({ points }: { points: OutputPoint[] }) {
  const [line, setLine] = useState<ProductLine>("TR");
  const nav = useDashGo(), href = useHrefWith();
  const bars = points.map(p => ({
    day: p.day, value: p.lines?.find(l => l.key === (line === "TR" ? "TX" : line))?.madeToday ?? null,
  }));
  const max = Math.max(1, ...bars.map(b => b.value ?? 0));
  return (
    <div className="flex flex-col gap-3 h-full">
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <h2 className="font-bold text-sm">7-day output</h2>
        <div className="flex gap-1" role="group" aria-label="Output chart line">
          {PRODUCT_LINES.map(l => <button type="button" key={l} aria-pressed={l === line} title={LINE_LABEL[l]}
            className="trend-toggle" onClick={() => setLine(l)}>{l}</button>)}
        </div>
      </div>
      <div className="trend-plot" role="group" aria-label={LINE_LABEL[line] + " · finished units per day"}>
        {bars.map(({ day, value }) => {
          const label = formatDate(day) + " · " + (value === null ? "No record" : formatQty(value) + " units");
          return <button type="button" className="trend-bar" key={day} disabled={value === null} title={label}
            aria-label={label} onClick={() => nav(href({ day }))}>
            <b>{value === null ? "—" : formatQty(value)}</b>
            <span style={{ height: (value ?? 0) / max * 76 + "%", background: "var(--line-" + line.toLowerCase() + ")" }} />
            <small>{day.slice(8)}/{day.slice(5, 7)}</small>
          </button>;
        })}
      </div>
      <p className="text-xs text-muted">Finished units · full days · all plan months · — no record</p>
    </div>
  );
}
