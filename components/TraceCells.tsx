"use client";

import { Meter } from "@/components/Meter";

// Trace's figure cells, shared by its tabs on all three lines (#1172): done of needed over a bar.

const pctOf = (v: number, req: number) => (req > 0 ? Math.round((v / req) * 100) : 0);

/** Trace's progress: the brand green until done, then the done green. */
export function TraceBar({ pct, className }: { pct: number; className?: string }) {
  return <Meter value={pct / 100} color={pct >= 100 ? "var(--ok-fg)" : "var(--brand)"} className={className} />;
}

/** One figure of a grid: done of required over its bar — a fixed width in the middle of the cell, so every column lines
 *  up under its head. */
export function StageCell({ done, of, strong = false, title }: { done: number; of: number; strong?: boolean; title?: string }) {
  const pct = pctOf(Math.min(done, of), of);
  return (
    <td className="px-3 py-1.5 align-middle" title={title}>
      <div className="mx-auto w-24">
        <div className="flex items-baseline justify-center gap-0.5 tabnum">
          <span className={`${strong ? "font-extrabold" : "font-bold"} ${of > 0 && done >= of ? "text-ok-fg" : done > 0 ? "" : "text-muted"}`}>{done}</span>
          <span className="text-label text-muted">/{of}</span>
        </div>
        <TraceBar pct={pct} className="mt-1" />
      </div>
    </td>
  );
}
