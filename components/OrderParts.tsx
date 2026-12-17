"use client";

import dynamic from "next/dynamic";

// An MO's Parts window (#390), loaded only when it opens, so the Plan Tracker and Trace stay in their first-load
// budget (docs/performance.md 3).
export const OrderPartsModal = dynamic(() => import("./OrderPartsModal").then((m) => m.OrderPartsModal), { ssr: false });

/** Trace's Progress tab (#1172), loaded when the tab opens. */
export const TraceProgress = dynamic(() => import("./TraceProgress").then((m) => m.TraceProgress), { ssr: false });
/** Trace's Parts map tab (#1172): the BoM's map, edited in place. */
export const TraceMap = dynamic(() => import("./OrderPartsModal").then((m) => m.MapHere), { ssr: false });
