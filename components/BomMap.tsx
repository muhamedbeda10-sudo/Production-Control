"use client";

import dynamic from "next/dynamic";

// Trace's landing: the line's active BoMs (#536, ADR 0065), drawn on the server, its script after, split from Trace's
// first load so Trace stays in its budget (docs/performance.md 3). The Map tree tab left Trace (#1172).
export const ActiveBomsList = dynamic(() => import("./ActiveBoms").then((m) => m.ActiveBoms), {
  loading: () => <div className="h-64 rounded-2xl border border-border/60 bg-surface-2/60 animate-pulse" role="status" aria-label="Loading the active BoMs" />,
});
