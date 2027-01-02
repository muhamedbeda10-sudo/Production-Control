"use client";

import dynamic from "next/dynamic";

// The views of Orders and Plans: each comes with its first use, so the page opens light
// (docs/performance.md).

export const CallsPage = dynamic(() => import("./orders/CallsPage").then((m) => m.CallsPage));
export const OrderList = dynamic(() => import("./OrderList").then((m) => m.OrderList));
export const StationList = dynamic(() => import("./StationList").then((m) => m.StationList));
export const DelayRecord = dynamic(() => import("./DelayRecord").then((m) => m.DelayRecord));
export const WorkingPage = dynamic(() => import("./orders/WorkingPage").then((m) => m.WorkingPage));
export const FinishedPage = dynamic(() => import("./orders/FinishedPage").then((m) => m.FinishedPage));
export const AskedPage = dynamic(() => import("./orders/AskedPage").then((m) => m.AskedPage));
export const PlanGridPage = dynamic(() => import("./plans/PlanGridPage").then((m) => m.PlanGridPage));
export const MachinesPlan = dynamic(() => import("./plans/MachinesPlan").then((m) => m.MachinesPlan));
export const MachineDay = dynamic(() => import("./plans/MachineDay").then((m) => m.MachineDay));
export const MonthPage = dynamic(() => import("./plans/MonthPage").then((m) => m.MonthPage));
export const WeekView = dynamic(() => import("./plans/WeekView").then((m) => m.WeekView));
export const PlansView = dynamic(() => import("./plans/PlansView").then((m) => m.PlansView));
export const WeekPlans = dynamic(() => import("./plans/PlansView").then((m) => m.WeekPlans));
export const MonthsPage = dynamic(() => import("./plans/MonthsPage").then((m) => m.MonthsPage));
export const ComparePage = dynamic(() => import("./plans/ComparePage").then((m) => m.ComparePage));
export const EndedCard = dynamic(() => import("./plans/WeekCards").then((m) => m.EndedCard));
export const LateDays = dynamic(() => import("./plans/Later").then((m) => m.LateDays));
export const EndedAt = dynamic(() => import("./plans/Later").then((m) => m.EndedAt));
export const WeekDays = dynamic(() => import("./plans/Later").then((m) => m.WeekDays), { loading: () => <div style={{ blockSize: 290 }} /> });
export const FactoryMap = dynamic(() => import("./plans/FactoryMap").then((m) => m.FactoryMap), { loading: () => <div style={{ blockSize: 740 }} /> });
