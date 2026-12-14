import "./dashboard.css";
import { userCan } from "@/lib/server/access";
import { kpisOf } from "@/lib/server/kpis";
import { KpiTable } from "@/components/dashboard/KpiTable";
import { DelayChart, ManagementReportView } from "@/components/dashboard/ManagementReport";
import { ReportCharts } from "@/components/dashboard/ReportCharts";
import { managementReport } from "@/lib/tracking/managementReport";
import { delayGroups, needsRecovery } from "@/lib/tracking/dashboardInsights";
import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, Cog, Info, Truck, Users } from "lucide-react";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { noAttendanceOfDay, reportFor } from "@/lib/server/tracking";
import { userMessage } from "@/lib/server/errors";
import { ENG, orderPartsOf } from "@/lib/tracking/engine";
import { factoryDayISO, isoOf, parseISODate } from "@/lib/domain/dates";
import { SHIFTS, shiftOf } from "@/lib/tracking/days";
import { DASH_STAGES, DAY_STEPS, dashMonths, dashView, delayedCount, type DashLine } from "@/lib/tracking/dashboard";
import { lastMtrDay, monthName } from "@/lib/tracking/oldTracker";
import { MtrNote } from "@/components/MtrNote";
import { traceHref } from "@/lib/domain/links";
import { PageHead, pctClass } from "@/components/ui";
import { Badge } from "@/components/Badge";
import { LINE_ICON, STAGE_ICON } from "@/components/icons";
import { Kpi, KpiStrip } from "@/components/primitives";
import { Meter } from "@/components/Meter";
import { TableEmpty, TableFrame } from "@/components/DataTable";
import { DashboardBar } from "@/components/dashboard/DashboardBar";
import { DashFrame, DashboardLinks } from "@/components/dashboard/DashFrame";
import { ExecutiveOverview } from "@/components/dashboard/ExecutiveOverview";
import { Suspense } from "react";
import { ReportExcelButton } from "@/components/report/ReportExcelButton";
import { formatDate, formatDateTime, formatFigure, formatPercent } from "@/lib/domain/format";
import { canSeePath } from "@/lib/domain/tabs";
import type { ProductLine } from "@/lib/domain/lines";

// The Dashboard (Beda 09-12 17:23): a page of its own. The sheet Dashboard's concept — plan status per line, the report
// day, done per stage, output vs target, the MOs by status, component progress, the delayed MOs — in the app's look,
// every figure a link to the rows behind it. The report's Excel file is made here only.

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard — ATC" };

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
/** The engine's due day ("10-12-2026", maybe after a weekday) in the app's format; any other text as it is. */
function dueText(due: string): string {
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(due);
  return m ? formatDate(`${m[3]}-${m[2]}-${m[1]}`) : due;
}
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
  const shift = shiftOf(sp.shift);
  const [rep, shiftRun, user] = await Promise.all([
    reportFor(sp.day, "full"), shift.id === "full" ? null : reportFor(sp.day, shift.id), getCurrentUser(),
  ]);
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
  const hidden = hiddenTabsOf(user);
  const blocks = orderPartsOf(rep.out).filter(b=>!month || b.month===month);
  const projected = new Map(rep.out.result.orders.map(o=>[o.key,o.projectedFinish]));
  const delayed = delayedCount(v); // the tiles' figure: the list below shows the oldest DASH_DEL of them (#274)
  const day = rep.rd !== null ? isoOf(rep.rd) : "";
  const days = rep.days.map((d) => ({ iso: isoOf(d), label: dayText(d) }));
  if (rep.rd !== null && !rep.days.includes(rep.rd)) days.unshift({ iso: day, label: dayText(rep.rd) });
  // reportFor defaults to the last recorded day. Never silently attribute that report to a different date.
  const pickedDay = sp.day && parseISODate(sp.day) ? sp.day : day;
  const filters = <DashboardBar days={days} day={pickedDay} today={factoryDayISO(new Date())} shift={shift.id} shifts={SHIFTS} months={months} month={month ?? ""} />;
  if (pickedDay !== day) {
    return (
      <DashFrame>
        <PageHead title="Dashboard">{filters}</PageHead>
        <TableEmpty framed title={`No production recorded on ${formatDate(pickedDay)}`}
          hint="Choose a marked day on the timeline or return to the last recorded day."
          action={<Link className="btn btn-primary" href={`/dashboard?${new URLSearchParams({ day, shift: shift.id, month: month ?? "" })}`}>View {formatDate(day)}</Link>} />
      </DashFrame>
    );
  }
  if (shift.id !== "full" && (!shiftRun || shiftRun.rd !== rep.rd || shiftRun.importedAt.getTime() !== rep.importedAt.getTime())) {
    return <TableEmpty framed title="Production changed while loading. Refresh the dashboard." />;
  }
  const production = shiftRun ? dashView(shiftRun.out, null).day : v.day;
  const report = managementReport(rep.out, month);
  const rows = report.lines.flatMap(l => l.rows);
  const reportAccess = user && userCan(user, "report.read");
  const delaysHref = (key: DashLine) => "/dashboard?" + new URLSearchParams({
    day, shift: shift.id, month: month ?? "", lineOf: LINE_OF_DASH[key], status: "Delayed",
  }) + "#orders";
  // a line's Plan Tracker on exactly the figure's rows: its plan, the picked month, open orders or all of them
  // (the address names every filter, so none saved from an earlier visit narrows it — lib/domain/filterAddress.ts)
  // a stage's figure opens the sheet on that stage's columns (its Dept pick)
  const tracker = (key: DashLine, status: "" | "all" | "closed" = "", stage = "") => `/tracker?${new URLSearchParams({
    line: LINE_OF_DASH[key], month: month ? monthName(month) ?? month : "", status, stage: stagePick(key, stage), ...(status ? { closed: "1" } : {}),
  })}`;
  // what was recorded on the report day, stage by stage: the Log page's day (its Day summary)
  const dayLog = (output: string, bothShifts = false) => {
    const p = new URLSearchParams({ day, output });
    if (!bothShifts && shift.id !== "full") p.set("shift", shift.label);
    return `/log?${p}`;
  };
  const anchored = new Set<DashLine>(); // the first delayed MO of each line carries its line's anchor
  const scope = month ? `MOs planned in ${month}` : "All plan MOs";
  const dayName = rep.rd !== null ? dayText(rep.rd) : "";
  // department shifts that recorded production with no attendance paper: they count 0 people (#402), on the shift shown
  const noAttendance = day ? await noAttendanceOfDay(day, shift.id === "full" ? undefined : shift.label).catch((e: unknown) => { userMessage(e, "read the day's attendance gaps"); return []; }) : [];
  const lastMtr = lastMtrDay(rep.inp), mtrTo = lastMtr === null ? null : isoOf(lastMtr);

  return (
    <DashFrame>
      <PageHead title="Dashboard" actions={<>
        <span className="text-xs text-muted max-sm:hidden" title="When the data last changed">Updated {formatDateTime(rep.importedAt)}</span>
        {reportAccess && day && <>
          <ReportExcelButton day={day} label="Production Excel" />
          <ReportExcelButton day={day} label="Management Excel" path="/api/report/management"
            title="Full day, all lines and plan months, including KPIs. Order filters do not limit this file." />
        </>}
      </>}>
        {filters}
      </PageHead>

      <DashboardLinks />
      <ReportCharts report={rep} lines={month ? dashView(rep.out, null).lines : v.lines}
        reasons={<DelayChart groups={delayGroups(rows)} missing={rows.filter(needsRecovery).length} scope={scope} />} />

      <Section title="Plan status" sub={`Units · ${scope} · through ${dayName}`}>
        <div className="grid gap-3 md:grid-cols-3">
          {v.lines.map((l) => {
            const all = tracker(l.key, "all");
            const Icon = LINE_ICON[LINE_OF_DASH[l.key]];
            const delays = (
              <Badge tone={l.delayed ? "danger" : "neutral"} icon={l.delayed ? <AlertTriangle size={12} /> : undefined}
                title={`${l.inProgress} not late · ${l.finished} finished`}>
                {l.none ? "—" : fmt(l.delayed)} delayed
              </Badge>
            );
            const line = LINE_OF_DASH[l.key];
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
                  {l.delayed ? (
                    <Link prefetch={false} href={delaysHref(l.key)} aria-label={`${l.name} · ${fmt(l.delayed)} delayed MOs`}>{delays}</Link>
                  ) : delays}
                </div>
                <div className="dash-counts">
                  <Link prefetch={false} href={all}>
                    Planned<strong>{l.none ? "—" : fmt(l.planned)}</strong>
                  </Link>
                  <Link prefetch={false} href={all} title="Done units include partially completed orders">
                    Done<strong className="text-ok-fg">{l.none ? "—" : fmt(l.done)}</strong>
                  </Link>
                  <Link prefetch={false} href={tracker(l.key)} title="Planned minus done">
                    Remaining<strong>{l.none ? "—" : fmt(l.remaining)}</strong>
                  </Link>
                </div>
                <Link prefetch={false} href={all} className="block text-fine text-muted"
                  title="Average progress of all components, every stage counted">
                  <span className="flex items-baseline justify-between mb-1.5">
                    Achievement <b className="text-md tabnum" style={{ color: LINE_INK[l.key] }}>{formatPercent(l.achievement)}</b>
                  </span>
                  <Meter value={l.achievement ?? 0} color={LINE_COLOR[l.key]} />
                </Link>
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

      <div id="production" className="scroll-mt-24">
        <Section title="Daily production" sub={`${dayName} · ${shift.label} · all plan months`}>
          <KpiStrip className="dash-day">
            <Tile href={`/shifts?${new URLSearchParams({ day, view: "downtime" })}`} icon={<Cog size={16} />} label="Machines / stations" value={fmt(production.machines)} sub={`${production.entries} log entries${production.issues ? ` · ${production.issues} flagged` : ""}`} />
            {DAY_STEPS.map(([s, done]) => {
              const Stage = STAGE_ICON[s === "Cutting" ? "Cut" : s];
              return <Tile icon={<Stage size={16} />} key={s} href={dayLog(s)} label={`Pieces ${done}`} value={fmt(production.pcs[s] ?? 0)}
                sub={shift.id === "full" ? `Day ${fmt(production.pcsDay[s])} · Night ${fmt(production.pcsNight[s])}` : `${shift.label} shift`} />;
            })}
            <Tile href={`/log/mtr?${new URLSearchParams({ from: day, to: day })}`} icon={<Truck size={16} />} label="Supplied to Area 2" value={fmt(production.supplied)} sub={`${production.mtrLines} MTR rows · full day`} />
            <Tile href={`/log?${new URLSearchParams({ day, kind: "att", ...(shift.id === "full" ? {} : { shift: shift.label }) })}`} icon={<Users size={16} />} label="Workers present" value={fmt(production.present)} sub={`TR ${production.presentTR} · LV/MB ${production.presentLV} · absent ${production.absent}`}
              alert={noAttendance.length ? `${noAttendance.length} shift${noAttendance.length === 1 ? "" : "s"} with production, no attendance paper` : undefined} />
          </KpiStrip>
        </Section>
      </div>
      <div id="today" className="scroll-mt-24">
        <Section title="Executive overview" sub="Units · as of today · hover a heading for how it is counted">
          <Suspense fallback={<p className="text-xs text-muted">Working out the overview…</p>}>
            <ExecutiveOverview reportDay={day} month={month} />
          </Suspense>
        </Section>
      </div>
      <details className="dashboard-detail scroll-mt-24" id="kpis">
        <summary>Production KPIs · week and month to {dayName} · all lines</summary>
        <Suspense fallback={<p>Loading KPIs…</p>}><Periods day={day} /></Suspense>
      </details>
      <details className="dashboard-detail scroll-mt-24" id="analysis">
        <summary>Stage analysis · components and shift comparison · {fmt(delayed)} delayed MOs</summary>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Section title="Done per stage" sub={`${scope} · complete units ÷ planned`}>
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

          <Section title="Pieces per stage" sub={`${dayName} · Day vs Night`}>
            <Bars rows={DAY_STEPS.map(([s]) => ({ label: s, href: dayLog(s, true), parts: [
              { n: v.day.pcsDay[s], name: "Day", color: "var(--viz-5)" }, { n: v.day.pcsNight[s], name: "Night", color: "var(--viz-4)" }] }))} />
          </Section>
        </div>

        <div className="mt-5 space-y-5">
          <Section title="Component progress" sub={`${scope} · units done ÷ units required`}>
            <div className="grid gap-5 lg:grid-cols-3">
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

          <Section title={`Delayed MOs · ${fmt(delayed)}`} sub={`${scope} · ${delayed > v.delayed.length ? `the ${v.delayed.length} oldest listed` : "oldest due first"} · tap an MO for its trace`}>
            {v.delayed.length === 0 ? <TableEmpty framed title="No delayed MOs" /> : (
              <Table head={["MO", "SOI", "Line", "Planned", "Done", "Left", "Due", "Projected finish", "Days late", "Achieved", "Why late", "Still open"]}>
                {v.delayed.map((d, i) => {
                  const projection = blocks.filter(b=>b.line===d.key && b.mo===d.mo).map(b=>projected.get(b.key));
                  const finish=projection.length===1 ? projection[0] : null;
                  const first = !anchored.has(d.key) && !!anchored.add(d.key);
                  return (
                    <tr key={`${d.mo}|${i}`} id={first ? `delayed-${d.key}` : undefined} className="border-t scroll-mt-24">
                      <td className="p-2 whitespace-nowrap font-semibold"><Link prefetch={false} className="text-brand-ink hover:underline" href={traceHref({ mo: d.mo, line: LINE_OF_DASH[d.key] })}>{d.mo}</Link></td>
                      <td className="p-2 whitespace-nowrap">{d.soi}</td>
                      <td className="p-2" title={d.line !== LINE_OF_DASH[d.key] ? d.line : undefined}>{LINE_OF_DASH[d.key]}</td>
                      <td className="p-2 tabnum">{fmt(d.planned)}</td>
                      <td className="p-2 tabnum">{fmt(d.done)}</td>
                      <td className="p-2 tabnum font-semibold">{fmt(d.left)}</td>
                      <td className="p-2 whitespace-nowrap">{dueText(d.due)}</td>
                      <td className="p-2 whitespace-nowrap">{typeof finish==="number" ? formatDate(isoOf(finish)) : "—"}</td>
                      <td className="p-2 tabnum font-bold text-bad-fg">{d.daysLate ?? "—"}</td>
                      <td className={`p-2 tabnum ${pctClass(d.achieved)}`}>{formatPercent(d.achieved)}</td>
                      <td className="p-2 text-xs whitespace-nowrap"><span className="inline-flex items-center gap-1"><AlertTriangle size={12} className="text-bad-fg" aria-hidden />{d.why}</span></td>
                      <td className="p-2 text-xs text-muted min-w-64">{d.open}</td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Section>
        </div>
      </details>
      <div id="orders" className="scroll-mt-24">
        <Section title="Management report" sub={`${dayName} · full day · ${scope}`}>
          <ManagementReportView key={day} report={report} day={day} canEdit={!!user && userCan(user, "report.delays")} />
        </Section>
      </div>
    </DashFrame>
  );
}

async function Periods({ day }: { day: string }) {
  const periods = day && await kpisOf(day).catch((e: unknown) => { userMessage(e, "load the dashboard KPIs"); return null; });
  return periods ? <KpiTable periods={periods} /> : <p className="text-sm text-muted">KPIs unavailable for this day.</p>;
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

/** One stacked bar per row: its parts side by side in proportion, the figures in the legend line under it. */
function Bars({ rows }: { rows: { label: string; href?: string; parts: { n: number; name: string; color: string }[] }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.parts.reduce((s, p) => s + p.n, 0)));
  return (
    <div className="dash-chart">
      {rows.map((r) => {
        const total = r.parts.reduce((s, p) => s + p.n, 0);
        return (
          <Row key={r.label} href={r.href} title={`${r.label}: ${r.parts.map((p) => `${p.name} ${fmt(p.n)}`).join(" · ")}`}>
            <div className="flex items-baseline text-sm"><span className="font-semibold">{r.label}</span><span className="ms-auto tabnum text-muted">{fmt(total)}</span></div>
            <div className="mt-1 flex h-3 overflow-hidden rounded-sm bg-surface-2" style={{ width: `${(total / max) * 100}%`, minWidth: total ? "4px" : 0 }} aria-hidden>
              {r.parts.map((p) => p.n > 0 && <span key={p.name} style={{ flexGrow: p.n, background: p.color }} className="border-e-2 border-surface last:border-e-0" />)}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-label text-muted">
              {r.parts.map((p) => <span key={p.name} className="inline-flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm" style={{ background: p.color }} />{p.name} <b className="text-foreground tabnum">{fmt(p.n)}</b></span>)}
            </div>
          </Row>
        );
      })}
    </div>
  );
}

/** A bar row: a link to the rows behind it where there is an old-app screen for them, else plain. */
function Row({ href, title, children }: { href?: string; title: string; children: ReactNode }) {
  return href ? <Link prefetch={false} href={href} className="dash-row block" title={title}>{children}</Link> : <div className="dash-row block" title={title}>{children}</div>;
}

