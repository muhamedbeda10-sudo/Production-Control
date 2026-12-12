"use client";

import { X } from "lucide-react";

export interface TrackerFilter {
  key: string;
  label: string;
  value: string;
  onClear: () => void;
}

/** The tracker's active filters as chips, each cleared on a click — in the
 *  top bar with the filters (FilterBar's `scope`, Beda 12-12, #457), in sight
 *  even when a phone's filter controls are folded. Nothing when none is set:
 *  the filter bar already counts the rows. */
export function TrackerScope({ filters, onReset }: {
  filters: TrackerFilter[];
  onReset: () => void;
}) {
  if (filters.length === 0) return null;
  return (
    <div role="group" aria-label="Active tracker filters" className="tracker-scope no-print flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
      {filters.map((filter) => (
        <button
          key={filter.key} type="button" className="tracker-filter"
          onClick={filter.onClear} aria-label={`Clear ${filter.label}: ${filter.value}`}
          title={`${filter.label}: ${filter.value} — click to clear`}
        >
          <span className="truncate"><span className="font-normal">{filter.label}:</span> {filter.value}</span>
          <X size={12} className="shrink-0" aria-hidden />
        </button>
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={onReset}>Clear all</button>
    </div>
  );
}
