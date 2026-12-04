"use client";

import { LINE_LABEL, isProductLine } from "@/lib/domain/lines";
import { loadTone, type ResourceLoad } from "@/lib/domain/capacity";

// What Capacity's three views share: number formats, a load's tone, and one
// resource's row (its hours, its load, a bar in its tone).

export const TONE_PILL = { over: "pill-bad", tight: "pill-warn", ok: "pill-ok", none: "pill-muted" } as const;
export const TONE_BAR = { over: "bg-bad-fg", tight: "bg-warn-fg", ok: "bg-ok-fg", none: "bg-muted" } as const;
export const TONE_TEXT = { over: "text-bad-fg", tight: "text-warn-fg", ok: "text-ok-fg", none: "" } as const;
export const fmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d }));
export const pct = (u: number | null) => (u === null ? "no capacity" : `${Math.round(u * 100)}%`);
export const lineName = (l: string) => (isProductLine(l) ? LINE_LABEL[l] : l);

/** One resource's day (or horizon): its hours, its load, a bar in its tone. */
export function ResourceRow({ r, capHours, extra, bottleneck }: { r: ResourceLoad; capHours: number; extra?: React.ReactNode; bottleneck: boolean }) {
  const tone = loadTone(r.util);
  const w = r.util === null ? 0 : Math.min(100, Math.round(r.util * 100));
  return (
    <li className={`py-2 ${bottleneck ? "bg-bad-bg/40 -mx-2 px-2 rounded-lg" : ""}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-semibold text-sm min-w-0 break-words">{r.label}</span>
        <span className="text-[11px] text-muted">{r.kind === "machine" ? `machines ${r.machines.join(", ") || "none running"}` : r.basis === "set" ? "man-hours as set" : r.basis === "measured" ? "man-hours from the shift log" : r.basis === "headcount" ? "head count × shift" : "no man-hours"}</span>
        {bottleneck && <span className="pill pill-bad">Bottleneck</span>}
        <span className={`pill ${TONE_PILL[tone]} ms-auto`}>{pct(r.util)}</span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-surface-2 overflow-hidden" aria-hidden>
        <div className={`h-full ${TONE_BAR[tone]}`} style={{ width: `${w}%` }} />
      </div>
      <div className="mt-0.5 text-xs text-muted flex flex-wrap gap-x-3">
        <span>Load {fmt(r.loadHours)} h of {fmt(capHours)} h</span>
        {extra}
      </div>
    </li>
  );
}

