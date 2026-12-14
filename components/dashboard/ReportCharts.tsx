import { Suspense } from "react";
import { reportFor } from "@/lib/server/tracking";
import { userMessage } from "@/lib/server/errors";
import { formatDate, formatPercent, formatQty } from "@/lib/domain/format";
import { isoOf } from "@/lib/domain/dates";
import { dashView, type DashLineView } from "@/lib/tracking/dashboard";
import { outputWeek, dailyTarget } from "@/lib/tracking/dashboardInsights";
import { OutputTrend } from "./OutputTrend";

type Report = NonNullable<Awaited<ReturnType<typeof reportFor>>>;

async function Week({ report }: { report: Report }) {
  if (report.rd === null) return null;
  let points;
  try {
    points = await outputWeek(report.rd, report.days, async serial => {
      const run = serial === report.rd ? report : await reportFor(isoOf(serial), "full");
      if (!run || run.rd !== serial || run.importedAt.getTime() !== report.importedAt.getTime()) throw new Error("Data changed");
      return dashView(run.out, null).lines.map(({ key, madeToday }) => ({ key, madeToday }));
    });
  } catch (e) {
    userMessage(e, "load the seven-day trend");
    return <p role="status">Output history unavailable. Refresh to try again.</p>;
  }
  return <OutputTrend points={points} />;
}

export function ReportCharts({ report, lines, reasons }: {
  report: Report; lines: DashLineView[]; reasons: React.ReactNode;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[1.2fr_1fr_1fr]">
      <section className="dash-plan md:max-xl:col-span-2" aria-label="Production history">
        <Suspense fallback={<p className="text-sm text-muted">Loading 7-day output…</p>}><Week report={report} /></Suspense>
      </section>
      <section className="dash-plan" aria-label="Output vs target">
        <div className="flex items-baseline justify-between gap-1 flex-wrap">
          <h2 className="font-bold text-sm">Output vs target</h2>
          <span className="text-xs text-muted">{report.rd !== null && formatDate(isoOf(report.rd))}</span>
        </div>
        {lines.map(l => {
          const target = dailyTarget(l.madeToday, l.target);
          return <div key={l.key} className="text-xs tabnum">
            <div className="flex gap-2 items-baseline">
              <strong>{l.name}</strong>
              <span className="ms-auto">{formatQty(l.madeToday)} / {target ? formatQty(l.target) : "No target"}</span>
              {target && <b>{formatPercent(target.ratio)}</b>}
            </div>
            {target && <div className="target-track"><span style={{ width: Math.min(1, target.ratio) * 100 + "%", background: "var(--line-" + (l.key === "TX" ? "tr" : l.key.toLowerCase()) + ")" }} /></div>}
            <div className="flex justify-between gap-2 text-muted">
              <span>Day {formatQty(l.madeDay)} · Night {formatQty(l.madeNight)}</span>
              {target && <span>{target.gap === 0 ? "On target" : formatQty(Math.abs(target.gap)) + (target.gap > 0 ? " over" : " short")}</span>}
            </div>
          </div>;
        })}
        <p className="mt-auto text-xs text-muted">Units · full day · all plan months</p>
      </section>
      {reasons}
    </div>
  );
}
