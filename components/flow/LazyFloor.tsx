"use client";

import dynamic from "next/dynamic";

// The parts a page of the five opens on one of its tabs or steps only (#1257): drawn on the server as ever, their code
// fetched when that tab or step is opened, so the page's first load stays inside its budget (docs/performance.md 3).

export const AttendanceLog = dynamic(() => import("@/components/AttendanceLog").then((m) => m.AttendanceLog));
export const AttendanceTyping = dynamic(() => import("@/components/AttendanceTyping").then((m) => m.AttendanceTyping));
export const ShiftDowntime = dynamic(() => import("@/components/ShiftDowntime").then((m) => m.ShiftDowntime));
export const CloseoutClient = dynamic(() => import("@/components/CloseoutClient").then((m) => m.CloseoutClient));
export const MtrRowsView = dynamic(() => import("@/components/MtrRowsView").then((m) => m.MtrRowsView));
export const NoProductionTicks = dynamic(() => import("@/components/NoProductionTicks").then((m) => m.NoProductionTicks));
export const ShiftsWorkspace = dynamic(() => import("@/components/ShiftsWorkspace").then((m) => m.ShiftsWorkspace));
export const LogSearch = dynamic(() => import("@/components/LogSearch").then((m) => m.LogSearch));
export const LogShowVoided = dynamic(() => import("@/components/LogSearch").then((m) => m.LogShowVoided));
export const ShiftsLineFilter = dynamic(() => import("@/components/ShiftsLineFilter").then((m) => m.ShiftsLineFilter));
