import { redirect } from "next/navigation";
import { CircleCheck, Clock, TriangleAlert } from "lucide-react";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { getDailyReport } from "@/lib/server/dailyReport";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";
import { formatFigure as fmt } from "@/lib/domain/format";
import type { MoStatus, ReportRow } from "@/lib/domain/dailyReport";
import { PageHead } from "@/components/ui";
import { Badge, type BadgeTone } from "@/components/Badge";

export const metadata = { title: "Daily production report — ATC" };
export const dynamic = "force-dynamic";

const STATUS: Record<MoStatus, { tone: BadgeTone; Icon: typeof Clock }> = {
  Completed: { tone: "success", Icon: CircleCheck },
  "In Progress": { tone: "info", Icon: Clock },
  Delayed: { tone: "danger", Icon: TriangleAlert },
};

const pctText = (v: number | null) => (v === null ? "—" : `${fmt(v)}%`);

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <li className="bg-surface border rounded-xl px-3 py-2">
      <div className="text-xs font-bold text-muted">{label}</div>
      <div className="text-xl font-semibold tabnum ltr">{value}</div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </li>
  );
}

function Row({ r }: { r: ReportRow }) {
  const s = STATUS[r.status];
  return (
    <tr className="border-t">
      <td className="px-2 py-1 whitespace-nowrap">{r.line}</td>
      <td className="px-2 py-1 whitespace-nowrap">{r.so ?? "—"}</td>
      <td className="px-2 py-1 whitespace-nowrap">{r.soi ?? "—"}</td>
      <td className="px-2 py-1 whitespace-nowrap font-semibold">{r.mo}{r.onHold && <span className="text-muted"> (on hold)</span>}</td>
      <td className="px-2 py-1">{r.product}</td>
      <td className="px-2 py-1 whitespace-nowrap ltr">{r.fgCode ?? "—"}</td>
      <td className="px-2 py-1 text-end tabnum">{fmt(r.orderQty)}</td>
      <td className="px-2 py-1 text-end tabnum">{r.plannedToday === null ? "—" : fmt(r.plannedToday)}</td>
      <td className="px-2 py-1 text-end tabnum">{fmt(r.madeToday)}</td>
      <td className="px-2 py-1 text-end tabnum">{fmt(r.made)}</td>
      <td className="px-2 py-1 text-end tabnum">{fmt(r.fg)}</td>
      <td className="px-2 py-1 text-end tabnum">{fmt(r.remaining)}</td>
      <td className="px-2 py-1"><Badge tone={s.tone} icon={<s.Icon size={12} aria-hidden />}>{r.status}</Badge></td>
      <td className="px-2 py-1 text-end tabnum">{pctText(r.achievementPct)}</td>
      <td className="px-2 py-1 text-end tabnum">{pctText(r.shortagePct)}</td>
      <td className="px-2 py-1 whitespace-nowrap tabnum">{r.lastPlanDay ?? "—"}</td>
    </tr>
  );
}

const HEADS = ["Line", "SO", "SOI", "MO", "Product", "FG number", "Order qty", "Planned today", "Made today", "Made to date", "To FG", "Remaining", "Status", "Achievement", "Shortage", "Plan due"];

export default async function DailyReportPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  await guardTab("/dashboards/daily");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const today = factoryDayISO(new Date());
  const asked = (await searchParams).day;
  const day = asked && parseISODate(asked) && asked <= today ? asked : today;
  const { rows, summary } = await getDailyReport(day);

  return (
    <div className="space-y-3">
      <PageHead title="Daily production report" sub="Every order of both lines on the day · for the management report" />
      <form method="get" className="flex flex-wrap items-end gap-2" aria-label="Report day">
        <label className="flex flex-col text-xs font-bold text-muted">
          Day
          <input type="date" name="day" defaultValue={day} max={today} className="px-2.5 py-1.5 text-sm font-semibold ltr tabnum" />
        </label>
        <button type="submit" className="btn btn-primary">Show</button>
        <a href={`/dashboards/daily/excel?day=${day}`} className="btn btn-secondary" download>Excel</a>
      </form>

      <ul className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]" aria-label="Summary">
        <Tile label="Orders" value={fmt(summary.orders)} />
        <Tile label="Completed" value={fmt(summary.completed)} />
        <Tile label="In progress" value={fmt(summary.inProgress)} />
        <Tile label="Delayed" value={fmt(summary.delayed)} />
        <Tile label="Made today" value={fmt(summary.madeToday)} sub="both lines" />
        <Tile label="Day achievement" value={pctText(summary.dayAchievementPct)} sub={`${fmt(summary.madePlannedToday)} of ${fmt(summary.plannedToday)} planned (transformers)`} />
      </ul>

      {rows.length ? (
        <div className="bg-surface border rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Orders on {day}</caption>
            <thead className="text-xs text-muted text-start">
              <tr>{HEADS.map((h) => <th key={h} scope="col" className="px-2 py-1 text-start whitespace-nowrap">{h}</th>)}</tr>
            </thead>
            <tbody>{rows.map((r) => <Row key={`${r.line}|${r.mo}`} r={r} />)}</tbody>
          </table>
        </div>
      ) : (
        <div className="bg-surface border rounded-xl p-6 text-center text-muted">No open order and nothing made on this day.</div>
      )}
      <p className="text-xs text-muted">
        Made = complete units at the line&apos;s last stage (transformers: painted sets, the core shot-blasted; LV: painted). To FG = the Close-out log&apos;s rows ticked Done, as of now. Remaining = order qty − to FG. Delayed = its last plan day has passed with units still to make (an order on hold is never delayed). The panels have no weekly plan by day: their plan day is the end of their monthly plan, and Planned today stays —.
      </p>
    </div>
  );
}
