"use client";

import { useTransition } from "react";
import { Meter } from "@/components/Meter";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import type { Result } from "@/lib/domain/result";
import { LINE_LABEL, SHOP_LABEL, isProductLine } from "@/lib/domain/lines";
import { loadTone, type LabourBasis, type ResourceLoad } from "@/lib/domain/capacity";
import { formatFigure, formatPercent } from "@/lib/domain/format";
import { Badge } from "@/components/Badge";

// What Capacity's three views share: number formats, a load's tone, one
// resource's row (its hours, its load, a bar in its tone), and a write's
// pending state and note.

export type Msg = { ok: boolean; text: string } | null;

/** Runs a Capacity write: its note, and a rejected call (network, server
 *  fault) kept as a note rather than thrown to the route's error boundary.
 *  The action's revalidatePath brings the page's new figures. */
export function useCapWrite(setMsg: (m: Msg) => void) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Result<unknown>>, okText: string | null = "Saved.", done?: () => void) =>
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) setMsg({ ok: false, text: r.error });
        else { setMsg(okText ? { ok: true, text: okText } : null); done?.(); }
      } catch {
        setMsg({ ok: false, text: SAVE_UNCONFIRMED });
      }
    });
  return { pending, run };
}

/** Where a labour pool's man-hours come from, as the rows say it. */
export const BASIS_LABEL: Record<LabourBasis, string> = { day: "man-hours of the day's attendance", set: "man-hours as set", measured: "man-hours from the attendance", none: "no man-hours" };

const TONE_BADGE = { over: "danger", tight: "warning", ok: "success", none: "neutral" } as const;
const TONE_COLOR = { over: "var(--bad-fg)", tight: "var(--warn-fg)", ok: "var(--ok-fg)", none: undefined } as const;
export const TONE_TEXT = { over: "text-bad-fg", tight: "text-warn-fg", ok: "text-ok-fg", none: "" } as const;
export const fmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? "—" : formatFigure(n, d));
export const pct = (u: number | null) => formatPercent(u, "no capacity");
/** A line's name on Capacity: the setup's two shops (an item's line), or an order line (TR, LV, MB). */
export const lineName = (l: string) => (l in SHOP_LABEL ? SHOP_LABEL[l as keyof typeof SHOP_LABEL] : isProductLine(l) ? LINE_LABEL[l] : l);

/** One resource's day (or horizon): its hours, its load, a bar in its tone. */
export function ResourceRow({ r, capHours, extra, bottleneck }: { r: ResourceLoad; capHours: number; extra?: React.ReactNode; bottleneck: boolean }) {
  const tone = loadTone(r.util);
  return (
    <li className={`py-2 ${bottleneck ? "bg-bad-bg/40 -mx-2 px-2 rounded-card" : ""}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-semibold text-sm min-w-0 break-words">{r.label}</span>
        <span className="text-label text-muted">{r.kind === "machine" ? `machines ${r.machines.join(", ") || "none running"}` : BASIS_LABEL[r.basis ?? "none"]}</span>
        {bottleneck && <Badge tone="danger">Bottleneck</Badge>}
        <Badge tone={TONE_BADGE[tone]} className="ms-auto">{pct(r.util)}</Badge>
      </div>
      <Meter value={r.util ?? 0} color={TONE_COLOR[tone]} size="sm" className="mt-1 block" label={`${r.label} load`} valueText={pct(r.util)} />
      <div className="mt-0.5 text-xs text-muted flex flex-wrap gap-x-3">
        <span>Load {fmt(r.loadHours)} h of {fmt(capHours)} h</span>
        <span className="tabnum" title="Required run + setup minutes against the net available minutes">{formatFigure(r.requiredMin)} of {formatFigure(r.availableMin)} min</span>
        {r.deficitMin > 0 && <span className="tabnum font-semibold text-bad-fg">{formatFigure(r.deficitMin)} min short</span>}
        {extra}
      </div>
    </li>
  );
}

