"use client";

import type { ReactNode } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";

// Its own module (re-exported by DataTable) so the error pages, in every route's first load, do not carry the table kit.

/** Something failed: say so plainly and offer the retry. */
export function ErrorState({ title = "This page could not load", detail, onRetry }: { title?: string; detail?: ReactNode; onRetry?: () => void }) {
  return (
    <div className="dt-state" role="alert">
      <AlertTriangle size={22} className="text-bad-fg" aria-hidden />
      <p className="font-semibold">{title}</p>
      {detail && <p className="text-sm text-muted max-w-xl">{detail}</p>}
      {onRetry && (
        <button type="button" className="btn btn-sm btn-secondary mt-1" onClick={onRetry}>
          <RotateCw size={14} aria-hidden />Try again
        </button>
      )}
    </div>
  );
}
