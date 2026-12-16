"use client";

import { PaperLinks } from "@/components/PaperPanel";
import type { AttSource } from "@/lib/domain/attSources";

// Where one department shift's attendance came from (#914): the papers of its recording, opened in the page's paper
// panel (components/PaperPanel.tsx), and the row's note (who counted it, a copy from another day), whole on hover. Two
// rows or more add up (ADR 0120): each says its own figures.

const figuresText = (s: AttSource) => [`${s.present ?? 0} present`, s.absent ? `${s.absent} absent` : "", s.overtime ? `${s.overtime} OT` : ""].filter(Boolean).join(" · ");

export function AttSources({ sources }: { sources: readonly AttSource[] | undefined }) {
  if (!sources?.length) return null;
  return (
    <span className="mt-0.5 block space-y-0.5">
      {sources.map((s, i) => (
        <span key={i} className="block">
          {s.recording !== null && <PaperLinks recording={s.recording} />}
          {sources.length > 1 && <span className="font-semibold tabnum">{figuresText(s)} </span>}
          {s.note && <span className="line-clamp-2 text-muted" title={s.note}>{s.note}</span>}
        </span>
      ))}
    </span>
  );
}

