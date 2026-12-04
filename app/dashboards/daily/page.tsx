import { redirect } from "next/navigation";
import { CircleCheck, Clock, FileChartColumn, TriangleAlert } from "lucide-react";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { getDailyReport } from "@/lib/server/dailyReport";
import { factoryDayISO, pastDayOr } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { formatFigure as fmt } from "@/lib/domain/format";
import { REPORT_COLUMNS, type MoStatus, type ReportRow } from "@/lib/domain/dailyReport";
import { OrderLink, PageHead, Soi } from "@/components/ui";
import { EmptyState, Kpi, KpiStrip } from "@/components/primitives";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { Badge, type BadgeTone } from "@/components/Badge";

export const metadata = { title: "Daily production report — ATC" };
export const dynamic = "force-dynamic";

const STATUS: Record<MoStatus, { tone: BadgeTone; Icon: typeof Clock }> = {
  Completed: { tone: "success", Icon: CircleCheck },
  "In Progress": { tone: "info", Icon: Clock },
  Delayed: { tone: "danger", Icon: TriangleAlert },
};

const pctText = (v: number | null) => (v === null ? "—" : `${fmt(v)}%`);

/** A cell of the shared column list; the MO, the SOI and the status drawn as every table draws them. */
function Cell({ r, head, value, pct }: { r: ReportRow; head: string; value: string | number; pct?: boolean }) {
  if (head === "MO") return <td className="px-2 py-1 font-semibold"><OrderLink mo={r.mo} line={r.line} /></td>;
  if (head === "SOI") return <td className="px-2 py-1"><Soi soi={r.soi} link line={r.line} /></td>;
  if (head === "Status") {
    const s = STATUS[r.status];
    return <td className="px-2 py-1"><Badge tone={s.tone} icon={<s.Icon size={12} aria-hidden />}>{r.status}</Badge></td>;
  }
  if (typeof value === "number") return <td className="px-2 py-1 text-end tabnum">{pct ? pctText(value) : fmt(value)}</td>;
  return <td className="px-2 py-1 whitespace-nowrap">{value}</td>;
}

export default async function DailyReportPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  await guardTab("/dashboards/daily");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const today = factoryDayISO(new Date());
  const day = pastDayOr((await searchParams).day, today);
  const { rows, summary } = await getDailyReport(day);

  return (
    <div className="space-y-3">
      <PageHead title="Daily production report" sub="Every order of both lines on the day · for the management report" />
      <UrlDateSlicer
        encoding="day" mode="day" from={day} to={day} min={addDaysISO(today, -365)} max={today} today={today} presets={["today", "yesterday"]}
        end={<a href={`/dashboards/daily/excel?day=${day}`} className="btn btn-secondary" download>Excel</a>}
      />

      <KpiStrip label="Summary">
        <Kpi label="Orders" value={summary.orders} />
        <Kpi label="Completed" value={summary.completed} tone="text-ok-fg" />
        <Kpi label="In progress" value={summary.inProgress} />
        <Kpi label="Delayed" value={summary.delayed} tone={summary.delayed ? "text-bad-fg" : ""} />
        <Kpi label="Made today" value={summary.madeToday} sub="Complete units of both lines" />
        <Kpi label="Day achievement" value={pctText(summary.dayAchievementPct)} sub={`${fmt(summary.madePlannedToday)} of ${fmt(summary.plannedToday)} planned (transformers)`} />
      </KpiStrip>

      {rows.length ? (
        <div className="bg-surface border rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Orders on {day}</caption>
            <thead className="text-xs text-muted">
              <tr>
                <th scope="col" className="px-2 py-1 text-start">Line</th>
                {REPORT_COLUMNS.map((c) => <th key={c.head} scope="col" className="px-2 py-1 text-start whitespace-nowrap">{c.head}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.line}|${r.mo}`} className="border-t">
                  <td className="px-2 py-1">{r.line}</td>
                  {REPORT_COLUMNS.map((c) => <Cell key={c.head} r={r} head={c.head} value={c.cell(r)} pct={c.pct} />)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon={<FileChartColumn size={22} aria-hidden />} title="No open order and nothing made on this day." />
      )}
      <p className="text-xs text-muted">
        Made = complete units at the line&apos;s last stage (transformers: painted sets, the core shot-blasted; LV: painted). Transferred to FG = the Close-out log&apos;s rows ticked Done, as of now. Remaining = order qty − transferred to FG. Delayed = its last plan day has passed with units still to make (an order on hold is never delayed). The panels have no weekly plan by day: their plan day is the end of their monthly plan, and Planned today stays —.
      </p>
    </div>
  );
}
