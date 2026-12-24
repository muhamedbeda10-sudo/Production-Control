"use client";

import { useRouter } from "next/navigation";
import { AiChart, ChartPick } from "@/components/AiChart";
import { ChartExportOff, ChartPalette } from "@/components/AiChartFrame";
import { newHref } from "@/lib/domain/newPages";
import type { ChartView } from "@/lib/domain/reports/run";
import type { Accent } from "@/lib/domain/reports/spec";
import { accentColor, accentInk } from "./look";

/** One chart of a report's chart block (ADR 0107), drawn by the app's chart kit from the runner's input; a tapped
 *  category opens the rows behind it (the block's link). Loaded apart (LazyChart.tsx). */
export function ReportChart({ chart, colors }: { chart: ChartView["charts"][number]; colors?: Accent[] }) {
  const router = useRouter();
  // the definition's series colours (#823), a chart per line taking its line's colour for `line`
  const palette = colors?.length ? { fill: colors.map((c) => accentColor(c, chart.line)!), ink: colors.map((c) => accentInk(c)) } : null;
  const pick = Object.keys(chart.hrefs).length ? (name: string) => { const h = chart.hrefs[name]; if (h) router.push(newHref(h), { scroll: false }); } : null;
  return (
    <ChartExportOff.Provider value>
      <ChartPalette.Provider value={palette}>
        <ChartPick.Provider value={pick}><AiChart source={chart.input} streaming={false} /></ChartPick.Provider>
      </ChartPalette.Provider>
    </ChartExportOff.Provider>
  );
}
