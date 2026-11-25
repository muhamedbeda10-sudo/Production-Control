"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";

// What the AI is doing while it reads a file (a plan, a daily sheet, a photo): a spinning tile, the step it is
// likely on and the seconds ticking, over a bar that keeps moving — so a read of half a minute does not look
// stuck. The steps are a guide to the wait, moved on every few seconds, not a report from the server; the last
// one stays until the read answers. One look on every AI read (app/globals.css, .ai-reading).

export function AiReadingCard({
  title,
  subject,
  steps,
  hint = "Usually under a minute.",
  stepSeconds = 5,
  compact = false,
}: {
  title: string;
  /** What is being read — the file's name, "2 photos". */
  subject?: string;
  steps: string[];
  hint?: string;
  stepSeconds?: number;
  /** A strip over what is already on screen (a second read), not a card of its own. */
  compact?: boolean;
}) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const since = Date.now();
    const id = setInterval(() => setSecs(Math.round((Date.now() - since) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  const step = steps.length ? steps[Math.min(steps.length - 1, Math.floor(secs / stepSeconds))] : "";
  return (
    <div className={`ai-reading ${compact ? "ai-reading-compact" : ""}`} role="status" aria-live="polite">
      <span className="ai-reading-orb" aria-hidden><Sparkles size={compact ? 14 : 18} /></span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-bold text-sm">{title}</span>
          {subject && <span className="text-xs text-muted truncate max-w-full" dir="auto">{subject}</span>}
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="ai-dots" aria-hidden><span /><span /><span /></span>
          {step && <span className="ai-live-text">{step}…</span>}
          <span className="ai-live-time ms-auto" aria-hidden>{secs}s</span>
        </div>
        <div className="ai-reading-bar" aria-hidden><span /></div>
        {!compact && hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
    </div>
  );
}
