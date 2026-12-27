"use client";

import dynamic from "next/dynamic";

// The views of Orders beside its first: each comes with its first use, so the page opens light (docs/performance.md).

export const OrderList = dynamic(() => import("./OrderList").then((m) => m.OrderList));
export const WeekView = dynamic(() => import("./WeekView").then((m) => m.WeekView));
export const EndedAt = dynamic(() => import("./WeekView").then((m) => m.EndedAt));
export const PlansView = dynamic(() => import("./PlansView").then((m) => m.PlansView));
export const WeekPlans = dynamic(() => import("./PlansView").then((m) => m.WeekPlans));
export const DelayRecord = dynamic(() => import("./DelayRecord").then((m) => m.DelayRecord));
