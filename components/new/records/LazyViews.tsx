"use client";

import dynamic from "next/dynamic";

// The views of Records a person opens less often than its rows: each comes with its first use, so the page opens light
// (the budget of a page, docs/performance.md). Still made on the server, so nothing jumps in.

export const PapersView = dynamic(() => import("./PapersView").then((m) => m.PapersView));
export const MachinesView = dynamic(() => import("./MachinesView").then((m) => m.MachinesView));
export const OutsideView = dynamic(() => import("./OutsideView").then((m) => m.OutsideView));
export const AttendanceView = dynamic(() => import("./AttendanceView").then((m) => m.AttendanceView));
export const StopsView = dynamic(() => import("./StopsView").then((m) => m.StopsView));
