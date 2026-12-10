"use client";

import { useTransition } from "react";
import { Meter } from "@/components/Meter";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import { LINE_LABEL, isProductLine, type ProductLine } from "@/lib/domain/lines";
import { CAPACITY_LINE_NAME } from "@/lib/domain/capacity";
import { loadTone, type LabourBasis, type ResourceLoad } from "@/lib/domain/capacity";

// What Capacity's three views share: number formats, a load's tone, one
// resource's row (its hours, its load, a bar in its tone), and a write's
// pending state and note.

export type Msg = { ok: boolean; text: string } | null;

/** Runs a Capacity write: its note, and a rejected call (network, server
 *  fault) kept as a note rather than thrown to the route's error boundary.
 *  The action's revalidatePath brings the page's new figures. */
export function useCapWrite(setMsg: (m: Msg) => void) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okText: string | null = "Saved.", done?: () => void) =>
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) setMsg({ ok: false, text: r.error ?? "Failed." });
        else { setMsg(okText ? { ok: true, text: okText } : null); done?.(); }
      } catch {
        setMsg({ ok: false, text: SAVE_UNCONFIRMED });
      }
    });
  return { pending, run };
}

/** Where a labour pool's man-hours come from, as the rows say it. */
export const BASIS_LABEL: Record<LabourBasis, string> = { set: "man-hours as set", measured: "man-hours from the attendance", headcount: "head count × shift", none: "no man-hours" };

const TONE_PILL = { over: "pill-bad", tight: "pill-warn", ok: "pill-ok", none: "pill-muted" } as const;
const TONE_COLOR = { over: "var(--bad-fg)", tight: "var(--warn-fg)", ok: "var(--ok-fg)", none: undefined } as const;
export const TONE_TEXT = { over: "text-bad-fg", tight: "text-warn-fg", ok: "text-ok-fg", none: "" } as const;
export const fmt = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d }));
export const pct = (u: number | null) => (u === null ? "no capacity" : `${Math.round(u * 100)}%`);
/** A line's name on Capacity: the setup's two shops (an item's line), or an order line (TR, LV, MB). */
export const lineName = (l: string) => (l in CAPACITY_LINE_NAME ? CAPACITY_LINE_NAME[l as keyof typeof CAPACITY_LINE_NAME] : isProductLine(l) ? LINE_LABEL[l] : l);
/** An order line's name on the simulation's line picks. */
export const orderLineName = (l: ProductLine) => LINE_LABEL[l];

/** One resource's day (or horizon): its hours, its load, a bar in its tone. */
export function ResourceRow({ r, capHours, extra, bottleneck }: { r: ResourceLoad; capHours: number; extra?: React.ReactNode; bottleneck: boolean }) {
  const tone = loadTone(r.util);
  return (
    <li className={`py-2 ${bottleneck ? "bg-bad-bg/40 -mx-2 px-2 rounded-lg" : ""}`}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-semibold text-sm min-w-0 break-words">{r.label}</span>
        <span className="text-[11px] text-muted">{r.kind === "machine" ? `machines ${r.machines.join(", ") || "none running"}` : BASIS_LABEL[r.basis ?? "none"]}</span>
        {bottleneck && <span className="pill pill-bad">Bottleneck</span>}
        <span className={`pill ${TONE_PILL[tone]} ms-auto`}>{pct(r.util)}</span>
      </div>
      <Meter value={r.util ?? 0} color={TONE_COLOR[tone]} size="sm" className="mt-1 block" label={`${r.label} load`} valueText={pct(r.util)} />
      <div className="mt-0.5 text-xs text-muted flex flex-wrap gap-x-3">
        <span>Load {fmt(r.loadHours)} h of {fmt(capHours)} h</span>
        {extra}
      </div>
    </li>
  );
}

