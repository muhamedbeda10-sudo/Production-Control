import { redirect } from "next/navigation";
import { CircleCheck, Clock, FileSpreadsheet, TriangleAlert } from "lucide-react";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { getDailyReport } from "@/lib/server/dailyReport";
import { factoryDayISO, pastDayOr } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { formatFigure as fmt } from "@/lib/domain/format";
import { REPORT_COLUMNS, summaryFigures, type MoStatus, type ReportColumnId, type ReportRow } from "@/lib/domain/dailyReport";
import { OrderLink, PageHead, Soi } from "@/components/ui";
import { Kpi, KpiStrip } from "@/components/primitives";
import { TableEmpty, TableFrame, Th } from "@/components/DataTable";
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
function Cell({ r, id, value, pct }: { r: ReportRow; id: ReportColumnId; value: string | number; pct?: boolean }) {
  if (id === "mo") return <td className="px-2 py-1 font-semibold"><OrderLink mo={r.mo} line={r.line} /></td>;
  if (id === "soi") return <td className="px-2 py-1"><Soi soi={r.soi} link line={r.line} /></td>;
  if (id === "status") {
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
        end={
          <a href={`/dashboards/daily/excel?day=${day}`} className="btn btn-secondary" download title="The report as management gets it: a summary and one sheet per line">
            <FileSpreadsheet size={15} aria-hidden /> Report workbook
          </a>
        }
      />

      <KpiStrip label="Summary">
        {summaryFigures(summary).map((f) => (
          <Kpi key={f.id} label={f.label} value={f.pct ? pctText(f.value) : (f.value ?? "—")} sub={f.sub}
            tone={f.id === "completed" ? "text-ok-fg" : f.id === "delayed" && f.value ? "text-bad-fg" : ""} />
        ))}
      </KpiStrip>

      <TableFrame>
        <table className="w-full text-sm border-collapse" aria-label={`Orders on ${day}`}>
          <thead>
            <tr className="text-left">
              <Th label="Line" />
              {REPORT_COLUMNS.map((c) => <Th key={c.id} label={c.head} num={c.num} />)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.line}|${r.mo}`} className="border-t">
                <td className="px-2 py-1">{r.line}</td>
                {REPORT_COLUMNS.map((c) => <Cell key={c.id} r={r} id={c.id} value={c.cell(r)} pct={c.pct} />)}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <TableEmpty title="No open order and nothing made on this day." />}
      </TableFrame>
      <p className="text-xs text-muted">
        Made = complete units at the line&apos;s last stage (transformers: painted sets, the core shot-blasted; LV: painted). Day shift / Night shift = the units made today on each shift, as the supervisor picked it on each record (a record from before the shift was asked stands apart, under No shift). Transferred to FG = the Close-out log&apos;s rows ticked Done, as of now. Remaining = order qty − transferred to FG. Delayed = its last plan day has passed with units still to make (an order on hold is never delayed). The panels have no weekly plan by day: their plan day is the end of their monthly plan, and Planned today stays —.
      </p>
    </div>
  );
}
