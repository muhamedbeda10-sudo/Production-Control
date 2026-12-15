"use client";

import { useRouter } from "next/navigation";
import { AiChart, ChartPick } from "@/components/AiChart";
import type { ChartView } from "@/lib/domain/reports/run";

/** One chart of a report's chart block (ADR 0107), drawn by the app's chart kit from the runner's input; a tapped
 *  category opens the rows behind it (the block's link). Loaded apart (components/LazyCharts.tsx). */
export function ReportChart({ chart }: { chart: ChartView["charts"][number] }) {
  const router = useRouter();
  const pick = Object.keys(chart.hrefs).length ? (name: string) => { const h = chart.hrefs[name]; if (h) router.push(h); } : null;
  return (
    <ChartPick.Provider value={pick}>
      <AiChart source={chart.input} streaming={false} />
    </ChartPick.Provider>
  );
}
