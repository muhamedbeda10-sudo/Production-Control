"use client";

import dynamic from "next/dynamic";

// An MO's Parts window (#390), loaded only when it opens, so the Plan Tracker and Trace stay in their first-load
// budget (docs/performance.md 3).
export const OrderPartsPanel = dynamic(() => import("./OrderPartsPanel").then((m) => m.OrderPartsPanel), { ssr: false });

/** The order page's Parts map (#1172): the BoM's map, edited in place. */
export const TraceMap = dynamic(() => import("./OrderPartsPanel").then((m) => m.MapHere), { ssr: false });
