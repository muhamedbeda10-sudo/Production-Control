"use client";

import dynamic from "next/dynamic";

// The views of Handover: each comes with its first use, so the page opens light (docs/performance.md).

export const PaintedView = dynamic(() => import("./PaintedView").then((m) => m.PaintedView));
export const ToLogView = dynamic(() => import("./ToLogView").then((m) => m.ToLogView));
export const LogView = dynamic(() => import("./LogView").then((m) => m.LogView));
export const ClosedView = dynamic(() => import("./ClosedView").then((m) => m.ClosedView));
export const MtrView = dynamic(() => import("./MtrView").then((m) => m.MtrView));
