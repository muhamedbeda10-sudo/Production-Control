"use client";

import dynamic from "next/dynamic";

// An MO's Parts window (#390), loaded only when it opens, so the Plan Tracker and Trace stay in their first-load
// budget (docs/performance.md 3).
export const OrderPartsModal = dynamic(() => import("./OrderPartsModal").then((m) => m.OrderPartsModal), { ssr: false });

/** The Parts window's content as a tab of Trace (#453), loaded when the tab opens. */
export const OrderPartsPanel = dynamic(() => import("./OrderPartsModal").then((m) => m.OrderPartsPanel), { ssr: false });
