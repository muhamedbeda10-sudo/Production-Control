import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, Clock, Cog, Info, Truck, Users } from "lucide-react";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { noAttendanceOfDay, reportFor } from "@/lib/server/tracking";
import { userMessage } from "@/lib/server/errors";
import { managementReportOf } from "@/lib/server/managementReport";
import { kpisOf } from "@/lib/server/kpis";
import { stopHoursIn } from "@/lib/server/downtime";
import { dashboardTrendOf } from "@/lib/server/dashboardTrend";
import { stopsPareto } from "@/lib/domain/downtime";
import { round1 } from "@/lib/domain/shifts";
import { delayReasonCounts, reportRows, type MgmtReport } from "@/lib/tracking/managementReport";
import { ENG, orderPartsOf } from "@/lib/tracking/engine";
import { factoryDayISO, isoOf, parseISODate } from "@/lib/domain/dates";
import { SHIFTS } from "@/lib/tracking/days";
import { DASH_STAGES, DAY_STEPS, dashMonths, dashView, type DashLine } from "@/lib/tracking/dashboard";
import { lastMtrDay, monthName } from "@/lib/tracking/oldTracker";
import { MtrNote } from "@/components/MtrNote";
import { PageHead, pctClass } from "@/components/ui";
import { Badge } from "@/components/Badge";
import { LINE_ICON, STAGE_ICON } from "@/components/icons";
import { Kpi, KpiStrip } from "@/components/primitives";
import { Meter } from "@/components/Meter";
import { TableEmpty, TableFrame } from "@/components/DataTable";
import { DashboardBar } from "@/components/dashboard/DashboardBar";
import { DashFrame } from "@/components/dashboard/DashFrame";
import { ExecutiveOverview } from "@/components/dashboard/ExecutiveOverview";
import { KpiTable } from "@/components/dashboard/KpiTable";
import { DashOrders } from "@/components/dashboard/DashOrders";
import { DelayReasonsChart, LineTrendChart } from "@/components/LazyCharts";
import { Suspense } from "react";
import { ReportExcelButton } from "@/components/report/ReportExcelButton";
import { formatDate, formatDateTime, formatFigure, formatPercent } from "@/lib/domain/format";
import { canSeePath } from "@/lib/domain/tabs";
import type { ProductLine } from "@/lib/domain/lines";

// The Dashboard (Beda 09-12 17:23; one screen with the Management report since #782, Beda 14-12): the lines once, the
// shift's production beside its run, the last 7 days and why orders are late, the readings as of now, the week's and
// month's KPIs, the stage details, and every MO of the three lines in one table with its delay note — every figure the
// engine's, each a link to the rows behind it. The reports start here.

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard — ATC" };

const MANAGEMENT_FILE = "The Management report as an Excel file: a summary, the KPIs and one sheet per line, the orders table's rows";

type Search = { day?: string; shift?: string; month?: string };
const fmt = (n: number) => formatFigure(n);
// the lines' shared colours (--line-*, app/globals.css): swatches, bars, meters
const LINE_COLOR: Record<DashLine, string> = { TX: "var(--line-tr)", LV: "var(--line-lv)", MB: "var(--line-mb)" };
/** The line's name as text: an ink of its colour that reads ≥ 4.5:1 on the page in both themes (audit UI-18). */
const LINE_INK: Record<DashLine, string> = { TX: "var(--line-tr-ink)", LV: "var(--line-lv-ink)", MB: "var(--line-mb-ink)" };
/** The engine's line in the app's words: the transformers are TR. */
const LINE_OF_DASH: Record<DashLine, ProductLine> = { TX: "TR", LV: "LV", MB: "MB" };
/** A serial day in the app's one date format ("Thu 10 Dec"), not the sheet's 10-12-2026 (audit UI-27). */
const dayText = (serial: number) => formatDate(isoOf(serial));
/** The Plan Tracker's Dept pick behind a Dashboard stage: the transformers' departments, the panels' and meter boxes'
 *  (their Weld column rides with Bending, as on the tracker); none where the line has no such column. */
function stagePick(line: DashLine, stage: string): string {
  const s = stage.toLowerCase();
  if (line === "TX") return s.startsWith("cut") || s.startsWith("bend") ? "Cut" : s.startsWith("weld") ? "Welding" : s.startsWith("paint") ? "Painting" : s.startsWith("deliver") ? "Delivered" : "";
  return s.startsWith("cut") || s.startsWith("punch") ? "Punching" : s.startsWith("bend") || s.startsWith("weld") ? "Bending" : s.startsWith("paint") ? "Painting" : "";
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Search> }) {
  await guardTab("/dashboard");
  const sp = await searchParams;
  const rep = await reportFor(sp.day, sp.shift);
  if (!rep?.out.result) {
    return (
      <>
        <PageHead title="Dashboard" />
        <TableEmpty framed title="No production data yet" hint="The recorded production and the plans could not be loaded." />
      </>
    );
  }
  const months = dashMonths(rep.out, ENG.monthsSort as (l: string[]) => string[]);
  const month = sp.month && months.includes(sp.month) ? sp.month : null;
  const v = dashView(rep.out, month);
  const user = await getCurrentUser();
  const hidden = hiddenTabsOf(user);
  const blocks = orderPartsOf(rep.out).filter(b=>!month || b.month===month);
  const day = rep.rd !== null ? isoOf(rep.rd) : "";
  const days = rep.days.map((d) => ({ iso: isoOf(d), label: dayText(d) }));
  if (rep.rd !== null && !rep.days.includes(rep.rd)) days.unshift({ iso: day, label: dayText(rep.rd) });
  // reportFor defaults to the last recorded day. Never silently attribute that report to a different date.
  const pickedDay = sp.day && parseISODate(sp.day) ? sp.day : day;
  const filters = <DashboardBar days={days} day={pickedDay} today={factoryDayISO(new Date())} shift={rep.shift.id} shifts={SHIFTS} months={months} month={month ?? ""} />;
  if (pickedDay !== day) {
    return (
      <DashFrame>
        <PageHead title="Dashboard">{filters}</PageHead>
        <TableEmpty framed title={`No production recorded on ${formatDate(pickedDay)}`}
          hint="Choose a marked day on the timeline or return to the last recorded day."
          action={<Link className="btn btn-primary" href={`/dashboard?${new URLSearchParams({ day, shift: rep.shift.id, month: month ?? "" })}`}>View {formatDate(day)}</Link>} />
      </DashFrame>
    );
  }
  // a line's Plan Tracker on exactly the figure's rows: its plan, the picked month, open orders or all of them
  // (the address names every filter, so none saved from an earlier visit narrows it — lib/domain/filterAddress.ts)
  // a stage's figure opens the sheet on that stage's columns (its Dept pick)
  const tracker = (key: DashLine, status: "" | "all" | "closed" | "delayed" = "", stage = "") => `/tracker?${new URLSearchParams({
    line: LINE_OF_DASH[key], month: month ? monthName(month) ?? month : "", status, stage: stagePick(key, stage), ...(status && status !== "delayed" ? { closed: "1" } : {}),
  })}`;
  // what was recorded on the report day, stage by stage: the Log page's day (its Day summary)
  const dayLog = (output: string, bothShifts = false) => {
    const p = new URLSearchParams({ day, output });
    if (!bothShifts && rep.shift.id !== "full") p.set("shift", rep.shift.label);
    return `/log?${p}`;
  };
  const scope = month ? `MOs planned in ${month}` : "All plan MOs";
  const dayName = rep.rd !== null ? dayText(rep.rd) : "";
  // department shifts that recorded production with no attendance paper: they count 0 people (#402), on the shift shown
  const noAttendance = day ? await noAttendanceOfDay(day, rep.shift.id === "full" ? undefined : rep.shift.label).catch((e: unknown) => { userMessage(e, "read the day's attendance gaps"); return []; }) : [];
  const lastMtr = lastMtrDay(rep.inp), mtrTo = lastMtr === null ? null : isoOf(lastMtr);
  const today = factoryDayISO(new Date());
  const [mgmt, stops] = await Promise.all([
    managementReportOf(day),
    stopHoursIn(day, day, new Date()).catch((e: unknown) => { userMessage(e, "read the day's machine stops"); return null; }),
  ]);
  const report: MgmtReport = mgmt?.day === day ? mgmt.report : { lines: [] };
  const rows = reportRows(report), reasons = delayReasonCounts(rows);
  const delayedMos = rows.filter((r) => r.status === "Delayed").length;
  const whole = new Map(report.lines.map((l) => [l.summary.line, l.summary])); // the report day's whole day, every plan MO
  const stopH = stops ? round1(stopsPareto(stops).unplannedH) : null;
  // the orders table on a line's delayed MOs: the address names the table's filters, the day / shift / month kept
  const ordersHref = (line: ProductLine) => `/dashboard?${new URLSearchParams({ ...(sp.day ? { day: sp.day } : {}), ...(sp.shift ? { shift: sp.shift } : {}), ...(sp.month ? { month: sp.month } : {}), lineOf: line, status: "Delayed" })}#orders`;
  // the Now readings' Delayed MOs: the orders table of the newest recorded day (the nearest to today), not the day picked
  const nowOrdersHref = (line: ProductLine) => `/dashboard?${new URLSearchParams({ lineOf: line, status: "Delayed" })}#orders`;
  const nowWord = today === day ? "Now" : `Now · ${formatDate(today)}`;

  return (
    <DashFrame>
      <PageHead title="Dashboard" actions={<>
        <span className="text-xs text-muted" title="When the data last changed">Updated {formatDateTime(rep.importedAt)}</span>
        <ReportExcelButton day={day} />
      </>}>
        {filters}
      </PageHead>
      {day !== today && <p className="flex items-start gap-1.5 text-xs text-muted" role="note">
        <Info size={14} className="shrink-0 mt-0.5" aria-hidden />
        Reviewing {formatDate(day)}: every figure is that day&apos;s, except the readings marked Now, which are as of today ({formatDate(today)}).
      </p>}

      <Section title="Lines" sub={`Plan month: ${month ?? "all"} · ${scope} · through ${dayName}`}>
        <div className="grid gap-3 md:grid-cols-3">
          {v.lines.map((l) => {
            const all = tracker(l.key, "all");
            const Icon = LINE_ICON[LINE_OF_DASH[l.key]];
            const line = LINE_OF_DASH[l.key];
            const delays = (
              <Badge tone={l.delayed ? "danger" : "neutral"} icon={l.delayed ? <AlertTriangle size={12} /> : undefined}
                title={`${l.inProgress} not late · ${l.finished} finished`}>
                {l.none ? "—" : fmt(l.delayed)} delayed MOs
              </Badge>
            );
            const planMonth = month ? monthName(month) ?? month : "";
            const open = blocks.filter(b=>b.line===l.key && b.status!=="Finished" && b.plannedQty>0);
            const delaysByStage = new Map<string,Set<string>>();
            for (const b of open) for (const c of b.components) {
              const stage=c.stages.find(s=>s.left>0 && s.stage && s.stage!=="Delivery");
              if (!stage) continue;
              const mos=delaysByStage.get(stage.stage) ?? new Set<string>();
              mos.add(b.mo);
              delaysByStage.set(stage.stage,mos);
            }
            const top=[...delaysByStage].sort((a,b)=>b[1].size-a[1].size)[0];
            const missing = new Set(open.filter(b=>b.components.some(c=>c.stages.some(s=>s.stage!=="Delivery" && s.parts.some(p=>p.missing)))).map(b=>b.mo)).size;
            const w = whole.get(line);
            return (
              <article key={l.key} className="dash-plan" aria-label={l.name}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link prefetch={false} href={all} className="flex items-center gap-2.5">
                    <span className="dash-icon" style={{ color: LINE_INK[l.key] }}><Icon size={22} aria-hidden /></span>
                    <div>
                      <h3 className="text-read font-bold">{l.name}</h3>
                      <p className="text-fine text-muted">{fmt(l.mos)} MOs · {fmt(l.open)} open</p>
                    </div>
                  </Link>
                  {/* the orders table has no plan month: with one picked, the month's delayed MOs are the Plan Tracker's */}
                  {l.delayed ? <Link prefetch={false} href={month ? tracker(l.key, "delayed") : ordersHref(line)} aria-label={`${l.name} · ${fmt(l.delayed)} delayed MOs`}>{delays}</Link> : delays}
                </div>
                <div className="dash-counts">
                  <Link prefetch={false} href={all} title="Whole units the plan asks for">
                    Planned units<strong>{l.none ? "—" : fmt(l.planned)}</strong>
                  </Link>
                  <Link prefetch={false} href={all} title="Whole units with every component at its finishing stage">
                    Done units<strong className="text-ok-fg">{l.none ? "—" : fmt(l.done)}</strong>
                  </Link>
                  <Link prefetch={false} href={tracker(l.key)} title="Planned minus done">
                    Remaining<strong>{l.none ? "—" : fmt(l.remaining)}</strong>
                  </Link>
                </div>
                <div className="grid grid-cols-2 gap-3 text-fine text-muted">
                  <Link prefetch={false} href={all} className="block" title="Whole units done ÷ planned">
                    <span className="flex items-baseline justify-between mb-1.5">Units complete <b className="text-md tabnum" style={{ color: LINE_INK[l.key] }}>{formatPercent(l.complete)}</b></span>
                    <Meter value={l.complete ?? 0} color={LINE_COLOR[l.key]} />
                  </Link>
                  <Link prefetch={false} href={all} className="block" title="Component achievement: the average progress of all components, every stage counted (half-made work counts here, not in units complete)">
                    <span className="flex items-baseline justify-between mb-1.5">Components <b className="text-md tabnum" style={{ color: LINE_INK[l.key] }}>{formatPercent(l.achievement)}</b></span>
                    <Meter value={l.achievement ?? 0} color={LINE_COLOR[l.key]} />
                  </Link>
                </div>
                {w && !w.none && <p className="text-fine text-muted tabnum">
                  Made on {dayName}: <b className="text-foreground">{fmt(w.madeOnDay)}</b> units (day {fmt(w.madeDay)} · night {fmt(w.madeNight)})
                  {w.suppliedOnDay !== null && <> · supplied {fmt(w.suppliedOnDay)} pcs (MTR)</>}
                </p>}
                {canSeePath(hidden,"/tracker",line) && <div className="flex justify-between gap-2 text-xs text-brand-ink font-semibold">
                  {top && <Link prefetch={false} href={"/tracker/assembly?"+new URLSearchParams({line,stage:top[0],month:planMonth})}>{top[0]} · {top[1].size} MOs waiting</Link>}
                  <Link prefetch={false} href={"/tracker/assembly?"+new URLSearchParams({line,filter:"missing",month:planMonth})}>{missing} MOs missing parts</Link>
                </div>}
              </article>
            );
          })}
        </div>
        {mtrTo && <p className="flex items-start gap-1.5 text-fine text-muted" role="note">
          <Info size={14} className="shrink-0 mt-0.5" aria-hidden />
          <MtrNote mtrTo={mtrTo} papersTo={rep.days[0] !== undefined ? isoOf(rep.days[0]) : null} countedTo={day || null} />
        </p>}
      </Section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section title="Shift production" sub={`${dayName} · ${rep.shift.label} · pieces per stage, all plan months`}>
          <KpiStrip className="dash-day">
            {DAY_STEPS.map(([s, done]) => {
              const Stage = STAGE_ICON[s === "Cutting" ? "Cut" : s];
              return <Tile icon={<Stage size={16} />} key={s} href={dayLog(s)} label={`Pieces ${done}`} value={fmt(v.day.pcs[s] ?? 0)}
                sub={rep.shift.id === "full" ? `Day ${fmt(v.day.pcsDay[s])} · Night ${fmt(v.day.pcsNight[s])}` : `${rep.shift.label} shift`} />;
            })}
            <Tile href={`/shifts?${new URLSearchParams({ day, view: "downtime" })}`} icon={<Cog size={16} />} label="Machines / stations" value={fmt(v.day.machines)} sub={`${v.day.entries} log entries${v.day.issues ? ` · ${v.day.issues} flagged` : ""}`} />
            <Tile href={`/shifts?${new URLSearchParams({ day, view: "downtime" })}`} icon={<Clock size={16} />} label="Unplanned stops" value={stopH === null ? "—" : `${fmt(stopH)} h`} sub="machine-hours · whole day" />
            <Tile href={`/log?${new URLSearchParams({ day, kind: "att", ...(rep.shift.id === "full" ? {} : { shift: rep.shift.label }) })}`} icon={<Users size={16} />} label="Workers present" value={fmt(v.day.present)} sub={`TR ${v.day.presentTR} · LV/MB ${v.day.presentLV} · absent ${v.day.absent}`}
              alert={noAttendance.length ? `${noAttendance.length} shift${noAttendance.length === 1 ? "" : "s"} with production, no attendance paper` : undefined} />
            <Tile href={`/log/mtr?${new URLSearchParams({ from: day, to: day })}`} icon={<Truck size={16} />} label="Supplied to Area 2" value={fmt(v.day.supplied)} sub={`${v.day.mtrLines} MTR rows · whole day`} />
          </KpiStrip>
        </Section>

        <Section title="Output vs daily target" sub={`${dayName} · whole day (day + night) · units · no shift target is set, so a shift is not judged`}>
          <div className="dash-chart">
            {v.lines.map((l) => {
              const line = LINE_OF_DASH[l.key], w = whole.get(line), target = l.target;
              const f = w && target ? w.madeOnDay / target : null;
              return (
                <Link prefetch={false} key={l.key} href={`/log?${new URLSearchParams({ day, lineOf: line })}`} className="dash-row block">
                  <div className="flex items-baseline gap-2 text-sm">
                    <span className="font-semibold" style={{ color: LINE_INK[l.key] }}>{l.name}</span>
                    <span className="ms-auto tabnum"><b>{w ? fmt(w.madeOnDay) : "—"}</b> <span className="text-muted">{target ? `of ${fmt(target)} a day` : "· no target set"}</span></span>
                    <span className={`tabnum font-bold ${f !== null && f >= 1 ? "text-ok-fg" : f !== null && f < 0.5 ? "text-bad-fg" : ""}`}>{formatPercent(f)}</span>
                  </div>
                  <Meter value={f ?? 0} mark={1 / Math.max(1, f ?? 1) } color={LINE_COLOR[l.key]} className="mt-1" />
                  <div className="text-label text-muted tabnum mt-0.5">{w
                    ? <>Day {fmt(w.madeDay)} · Night {fmt(w.madeNight)}{target ? ` · ${w.madeOnDay - target > 0 ? "+" : ""}${fmt(w.madeOnDay - target)} vs target` : ""}</>
                    : "The whole day's figures could not be read"}</div>
                </Link>
              );
            })}
          </div>
        </Section>
      </div>

      <Section title="Last 7 days" sub={`Units made a day to ${dayName} · whole days (the shift does not apply) · tap a day for its papers`}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Suspense fallback={<p className="text-xs text-muted">Working out the last 7 days…</p>}>
            <Trend day={day} />
          </Suspense>
          <DelayReasonsChart reasons={reasons} total={delayedMos} />
        </div>
      </Section>

      <Section title={nowWord} sub="Units · as of today, whatever day is picked · hover a heading for how it is counted">
        <Suspense fallback={<p className="text-xs text-muted">Working out the overview…</p>}>
          <ExecutiveOverview ordersHref={nowOrdersHref} />
        </Suspense>
      </Section>

      <div id="kpis" className="scroll-mt-24">
        <Suspense fallback={<p className="text-xs text-muted">Working out the week&apos;s and month&apos;s KPIs…</p>}>
          <Kpis day={day} />
        </Suspense>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section title="Done per stage" sub={`Plan month: ${month ?? "all"} · complete units ÷ planned`}>
          <Table head={["Line", ...DASH_STAGES]}>
            {v.stages.map((s) => {
              return (
                <tr key={s.name} className="border-t">
                  <td className="p-2 font-semibold" style={{ color: LINE_INK[s.line] }}>{s.name}</td>
                  {s.cells.map((c, k) => (
                    <td key={k} className="p-2">
                      {c.share === null ? <span className="text-muted">—</span> : (
                        <Link prefetch={false} href={tracker(s.line, "all", DASH_STAGES[k])} className="dash-cell">
                          <b className="tabnum">{formatPercent(c.share)}</b>
                          <Meter value={c.share} color={LINE_COLOR[s.line]} size="sm" />
                          <small className="text-muted tabnum">{c.text}</small>
                        </Link>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </Table>
        </Section>

        <Section title="Component progress" sub={`Plan month: ${month ?? "all"} · units done ÷ units required`}>
          <div className="grid gap-4">
            {v.heat.map((h) => {
              const ln = v.lines.find((l) => l.key === h.line)!;
              return (
                <Table key={h.line} caption={ln.name} head={["Component", ...h.stages]}>
                  {h.rows.map((r) => (
                    <tr key={r.name} className="border-t">
                      <td className="p-1.5 text-xs font-semibold whitespace-nowrap">{r.name}</td>
                      {r.cells.map((c, k) => (
                        <td key={k} className={`p-0 text-xs tabnum ${pctClass(c)}`}>
                          {c === null ? <span className="text-muted">—</span> : <Link prefetch={false} href={tracker(h.line, "all", h.stages[k])} className="block p-1.5">{formatPercent(c)}</Link>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </Table>
              );
            })}
          </div>
        </Section>
      </div>

      <section id="orders" className="dash-section min-w-0 space-y-2 scroll-mt-24" aria-label="Orders">
        <h2 className="flex flex-wrap items-baseline gap-x-3">Orders <span className="text-xs font-normal text-muted">{dayName} · whole day · every MO of the three lines open or worked on the day · the filters below narrow this table only</span>
          <span className="ms-auto font-normal"><ReportExcelButton day={day} path="/api/report/management" title={MANAGEMENT_FILE} /></span></h2>
        {mgmt?.day === day
          ? <DashOrders rows={rows} day={day} reasons={reasons.map((r) => r.reason)} canEdit={!!user && userCan(user, "report.delays")} />
          : <TableEmpty framed title="The orders could not be read" hint="Refresh the page in a minute." />}
      </section>
    </DashFrame>
  );
}

/** The last 7 days per line (one small chart each, Beda 14-12 card); under its own Suspense: up to 7 engine runs. */
async function Trend({ day }: { day: string }) {
  const trend = await dashboardTrendOf(day).catch((e: unknown) => { userMessage(e, "work out the last 7 days"); return null; });
  if (!trend) return <p className="text-sm text-muted">The last 7 days could not be read.</p>;
  return <>{trend.map((t) => <LineTrendChart key={t.line} trend={t} />)}</>;
}

/** The week's and month's KPIs to the report day (was the Management report's, #628 phase 3). */
async function Kpis({ day }: { day: string }) {
  const kpis = await kpisOf(day).catch((e: unknown) => { userMessage(e, "work out the KPIs"); return null; });
  return kpis ? <KpiTable periods={kpis} /> : null;
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="dash-section min-w-0 space-y-2" aria-label={title}>
      <h2 className="flex flex-wrap items-baseline gap-x-3">{title}{sub && <span className="text-xs font-normal text-muted">{sub}</span>}</h2>
      {children}
    </section>
  );
}

function Tile({ href, icon, label, value, sub, alert }: { href: string; icon: ReactNode; label: string; value: string; sub: string; alert?: string }) {
  return (
    <Link prefetch={false} href={href} className="dash-tile">
      <Kpi label={<><span aria-hidden>{icon}</span>{label}</>} value={value}>
        <div className="mt-1 text-label text-muted tabnum">{sub}</div>
        {alert && <div className="mt-1 flex items-start gap-1 text-label font-semibold text-bad-fg">
          <AlertTriangle size={12} aria-hidden className="mt-px shrink-0" />{alert}
        </div>}
      </Kpi>
    </Link>
  );
}

function Table({ head, caption, children }: { head: string[]; caption?: string; children: ReactNode }) {
  return (
    <TableFrame card density="own" enlarge={false}>
      <table className="w-full border-collapse text-sm text-center">
        {caption && <caption className="bg-surface-2 px-3 py-2 text-left font-bold">{caption}</caption>}
        <thead className="bg-brand-fill text-xs text-white">
          <tr>{head.map((h) => <th key={h} className="p-2 font-semibold whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </TableFrame>
  );
}
