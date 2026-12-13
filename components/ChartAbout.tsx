"use client";

import { Info } from "lucide-react";
import { Tooltip } from "@/components/Tooltip";

/**
 * A chart's title that explains the chart: rest the pointer on it (or on its
 * ⓘ), focus it or tap it, and a small card says what the chart shows and how
 * it is counted — the note the screen keeps off the card. Only the title where
 * there is nothing to say.
 */
export function ChartAbout({ title, about }: { title: string; about?: string }) {
  if (!about) return <>{title}</>;

  return (
    <Tooltip
      interactive
      side="bottom"
      label={`About: ${title}`}
      content={() => (
        <span className="flex flex-col gap-2 text-start">
          <span className="flex items-center gap-2 font-bold">
            <Info size={15} className="shrink-0 text-brand-ink" aria-hidden />
            {title}
          </span>
          <span className="leading-relaxed text-muted">{about}</span>
        </span>
      )}
    >
      <button type="button" className="inline-flex cursor-help items-center gap-1.5 text-start [letter-spacing:inherit] [text-transform:inherit] hover:text-brand-ink">
        {title}
        <Info size={14} className="shrink-0 text-muted" aria-hidden />
      </button>
    </Tooltip>
  );
}
