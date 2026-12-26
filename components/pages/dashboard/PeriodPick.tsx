"use client";

import { Segmented } from "hadi-ui";
import { useGo } from "@/components/pages/useAddress";
import { periodWords, type DashboardPeriod } from "@/lib/domain/dashboardPeriod";

/** The days of everything under it: this week, the last one, or the month. */
export function PeriodPick({ period, day, says }: { period: DashboardPeriod; day: string; says: string }) {
  const go = useGo(), words = periodWords(day);
  return (
    <div className="dash-period">
      <Segmented label="Days" value={period} onChange={(v) => go({ period: v === "month" ? "" : v })} options={(["week", "last", "month"] as const).map((p) => ({ value: p, label: words[p] }))} />
      <span className="hd-muted">{says}, for everything under it</span>
    </div>
  );
}
