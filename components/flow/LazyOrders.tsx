"use client";

import dynamic from "next/dynamic";

// The Orders page's other two views (#1271): drawn on the server, their code fetched when the view is opened
// (docs/performance.md 3).
export const DelaysView = dynamic(() => import("@/components/DelaysView").then((m) => m.DelaysView));
export const WeeklyPlanTrackerTable = dynamic(() => import("@/components/WeeklyPlanTrackerTable").then((m) => m.WeeklyPlanTrackerTable));
