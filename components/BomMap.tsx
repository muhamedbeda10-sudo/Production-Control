"use client";

import dynamic from "next/dynamic";

// Trace's BoM map (#536, ADR 0063), split from Trace's first load so Trace stays in its budget (docs/performance.md 3):
// the Map tab, loaded when it opens, and the landing's list of active BoMs (drawn on the server, its script after).
export const BomMapPanel = dynamic(() => import("./BomMapView").then((m) => m.BomMapPanel), { ssr: false });
export const ActiveBomsList = dynamic(() => import("./ActiveBoms").then((m) => m.ActiveBoms), {
  loading: () => <div className="h-64 rounded-2xl border border-border/60 bg-surface-2/60 animate-pulse" role="status" aria-label="Loading the active BoMs" />,
});
