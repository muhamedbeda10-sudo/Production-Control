"use client";

import dynamic from "next/dynamic";

// Recharts is the heaviest thing the browser downloads for this app, and it
// is only needed where a chart is drawn. Each chart module is split into its
// own chunk here and fetched when that page renders, with a quiet placeholder
// of the chart's height in the meantime — the numbers around it paint first.
// (Server pages cannot code-split a client component themselves, so the
// splitting has to happen in a client module like this one.)

function Placeholder({ h }: { h: number }) {
  return <div className="rounded-xl bg-surface-2/60 animate-pulse" style={{ height: h }} aria-hidden />;
}

export const ClosedPerDayChart = dynamic(() => import("./ClosedDashboardCharts").then((m) => m.ClosedPerDayChart), { ssr: false, loading: () => <Placeholder h={330} /> });
export const ClosedVsPreviousChart = dynamic(() => import("./ClosedDashboardCharts").then((m) => m.ClosedVsPreviousChart), { ssr: false, loading: () => <Placeholder h={330} /> });
export const LineTrendChart = dynamic(() => import("./dashboard/TrendCharts").then((m) => m.LineTrendChart), { ssr: false, loading: () => <Placeholder h={330} /> });
export const DelayReasonsChart = dynamic(() => import("./dashboard/TrendCharts").then((m) => m.DelayReasonsChart), { ssr: false, loading: () => <Placeholder h={260} /> });
