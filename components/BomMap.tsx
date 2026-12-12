"use client";

import dynamic from "next/dynamic";

// Trace's Map tab (#536), loaded only when the tab opens, so Trace stays in its first-load budget (docs/performance.md 3).
export const BomMapPanel = dynamic(() => import("./BomMapView").then((m) => m.BomMapPanel), { ssr: false });
