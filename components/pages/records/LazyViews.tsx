"use client";

import dynamic from "next/dynamic";

// The views of Records, a file each: a page brings the one it shows, so it opens light
// (the budget of a page, docs/performance.md). Still made on the server, so nothing jumps in.

export const RowsView = dynamic(() => import("./RowsView").then((m) => m.RowsView));
export const PapersView = dynamic(() => import("./PapersView").then((m) => m.PapersView));
export const AttendanceView = dynamic(() => import("./AttendanceView").then((m) => m.AttendanceView));
export const StopsView = dynamic(() => import("./StopsView").then((m) => m.StopsView));
/** All rows, by BoM (#1398). */
export const DayTreePage = dynamic(() => import("@/components/pages/tree/DayTreePage").then((m) => m.DayTreePage));
