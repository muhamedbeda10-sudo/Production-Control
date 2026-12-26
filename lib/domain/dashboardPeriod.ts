import { monthTitle } from "./dateSlicer";

/** The days the lower half of the Dashboard shows, up to the day picked (`?period=`); the month when none is named. */
export type DashboardPeriod = "week" | "last" | "month";
export const periodOf = (v: string | null | undefined): DashboardPeriod => (v === "week" || v === "last" ? v : "month");
export const periodWords = (day: string): Record<DashboardPeriod, string> => ({ week: "This week", last: "Last week", month: monthTitle(day).split(" ")[0] });
