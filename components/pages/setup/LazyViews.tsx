"use client";

import dynamic from "next/dynamic";

// The views of Setup beside its first, the parts maps: each comes with its first use, so the page opens light
// (docs/performance.md).

export const MapGapsView = dynamic(() => import("./MapGapsView").then((m) => m.MapGapsView));
export const AssistantLimit = dynamic(() => import("./AssistantLimit").then((m) => m.AssistantLimit));
export const ShiftHours = dynamic(() => import("./ShiftHours").then((m) => m.ShiftHours));
export const TableView = dynamic(() => import("./TableView").then((m) => m.TableView));
