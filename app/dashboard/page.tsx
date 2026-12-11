import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { guardTab } from "@/lib/server/auth";
import { noAttendanceOfDay, reportFor } from "@/lib/server/tracking";
import { userMessage } from "@/lib/server/errors";
import { noAttendanceOf } from "@/lib/tracking/paperChecks";
import { ENG } from "@/lib/tracking/engine";
import { isoOf } from "@/lib/domain/dates";
import { SHIFTS } from "@/lib/tracking/days";
import { DASH_STAGES, DAY_STEPS, dashMonths, dashView, delayedCount, type DashLine } from "@/lib/tracking/dashboard";
import { lastMtrDay, monthName } from "@/lib/tracking/oldTracker";
import { MtrNote } from "@/components/MtrNote";
import { traceHref } from "@/lib/domain/links";
import { PageHead, pctClass } from "@/components/ui";
import { Meter } from "@/components/Meter";
import { TableEmpty, TableFrame } from "@/components/DataTable";
import { DashboardBar } from "@/components/dashboard/DashboardBar";
import { DashFrame } from "@/components/dashboard/DashFrame";
import { ReportExcelButton } from "@/components/report/ReportExcelButton";
import { formatDate, formatDateTime, formatFigure, formatPercent } from "@/lib/domain/format";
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
  if (line === "TX") return s.startsWith("cut") ? "Cut" : s.startsWith("weld") ? "Welding" : s.startsWith("paint") ? "Painting" : s.startsWith("deliver") ? "Delivered" : "";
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
  const delayed = delayedCount(v); // the tiles' figure: the list below shows the oldest DASH_DEL of them (#274)
  const day = rep.rd !== null ? isoOf(rep.rd) : "";
  const days = rep.days.map((d) => ({ iso: isoOf(d), label: dayText(d) }));
  if (rep.rd !== null && !rep.days.includes(rep.rd)) days.unshift({ iso: day, label: dayText(rep.rd) });
  // a line's Plan Tracker on exactly the figure's rows: its plan, the picked month, open orders or all of them
  // (the address names every filter, so none saved from an earlier visit narrows it — lib/domain/filterAddress.ts)
  // a stage's figure opens the sheet on that stage's columns (its Dept pick)
  const tracker = (key: DashLine, status: "" | "all" | "closed" = "", stage = "") => `/tracker?${new URLSearchParams({
    line: LINE_OF_DASH[key], month: month ? monthName(month) ?? month : "", status, stage: stagePick(key, stage),
  })}`;
  // what was recorded on the report day, stage by stage: the Log page's day (its Day summary)
  const dayLog = `/log?${new URLSearchParams({ day })}`;
  const anchored = new Set<DashLine>(); // the first delayed MO of each line carries its line's anchor
  const scope = month ? `MOs planned in ${month}` : "all plan MOs";
  const dayName = rep.rd !== null ? dayText(rep.rd) : "";
  // department shifts that recorded production with no attendance paper: they count 0 people (#402), on the shift shown
  // (Paper gaps is a whole-day result: the page's own run when it is the whole day, else the day's whole-day run)
  const noAtt = !day ? []
    : rep.shift.id === "full" ? noAttendanceOf(rep.out)
    : ((await noAttendanceOfDay(day).catch((e: unknown) => { userMessage(e, "read the day's attendance gaps"); return null; })) ?? []).filter((g) => g.shift === rep.shift.label);
  const lastMtr = lastMtrDay(rep.inp), mtrTo = lastMtr === null ? null : isoOf(lastMtr);

  return (
    <DashFrame>
      <PageHead title="Dashboard" actions={<>
        <span className="text-xs text-muted" title="When the data last changed">Updated {formatDateTime(rep.importedAt)}</span>
        <ReportExcelButton day={day} />
      </>}>
        <DashboardBar days={days} day={day} shift={rep.shift.id} shifts={SHIFTS} months={months} month={month ?? ""} />
      </PageHead>

      <Section title="Plan status" sub={`${scope} · units · to ${dayName}`}>
        <div className="space-y-2">
          {v.lines.map((l) => {
            const all = tracker(l.key, "all"), open = tracker(l.key);
            return (
              <div key={l.key} className="grid gap-2 grid-cols-2 md:grid-cols-[9rem_repeat(5,minmax(0,1fr))] items-stretch">
                <div className="col-span-2 md:col-span-1 flex items-center gap-2 font-bold" style={{ color: LINE_INK[l.key] }}>
                  <span className="inline-block h-3 w-3 rounded-sm" style={{ background: LINE_COLOR[l.key] }} aria-hidden />{l.name}
                </div>
                <Tile href={all} label="Planned" value={l.none ? "—" : fmt(l.planned)} sub={`${l.mos} MOs · ${l.open} open`} />
                <Tile href={tracker(l.key, "closed")} label="Done" value={l.none ? "—" : fmt(l.done)} sub="all components finished" tone="ok" />
                <Tile href={open} label="Remaining" value={l.none ? "—" : fmt(l.remaining)} sub="planned − done" />
                <Tile href={all} label="Achievement" value={formatPercent(l.achievement)} sub="average progress of all components, every stage counted" meter={l.achievement} color={LINE_COLOR[l.key]} />
                <Tile href={l.delayed ? `#delayed-${l.key}` : undefined} label="Delayed MOs" value={l.none ? "—" : fmt(l.delayed)} sub={`${l.inProgress} not late · ${l.finished} finished`} tone={l.delayed ? "bad" : undefined} />
              </div>
            );
          })}
          {/* TX Done / open / finished go by the MTR: up to when it has deliveries (audit LOG-6) */}
          {mtrTo && <p className="text-xs text-center" role="note"><MtrNote mtrTo={mtrTo} papersTo={rep.days[0] !== undefined ? isoOf(rep.days[0]) : null} countedTo={day || null} /></p>}
        </div>
      </Section>

      <Section title="The report day" sub={`${dayName} · ${rep.shift.label}`}>
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
          <Tile href={`/shifts?${new URLSearchParams({ day, view: "downtime" })}`} label="Machines / stations" value={fmt(v.day.machines)} sub={`${v.day.entries} log entries${v.day.issues ? ` · ${v.day.issues} with issues` : ""}`} />
          {DAY_STEPS.map(([s, done]) => (
            <Tile key={s} href={dayLog} label={`Pieces ${done}`} value={fmt(v.day.pcs[s] ?? 0)}
              sub={`Day ${fmt(v.day.pcsDay[s])} · Night ${fmt(v.day.pcsNight[s])}`} />
          ))}
          <Tile href={tracker("TX", "all")} label="Supplied to Area 2" value={fmt(v.day.supplied)} sub={`${v.day.mtrLines} MTR lines`} />
          <Tile href={`/shifts?${new URLSearchParams({ day })}`} label="Workers present" value={fmt(v.day.present)} sub={`TR ${v.day.presentTR} · LV/MB ${v.day.presentLV} · absent ${v.day.absent}`}
            alert={noAtt.length ? `${noAtt.length} shift${noAtt.length === 1 ? "" : "s"} with production, no attendance paper` : undefined} />
        </div>
      </Section>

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

        <Section title="Output vs target" sub={`${dayName} · complete units made`}>
          <div className="space-y-3 rounded-card border p-3">
            {v.lines.map((l) => {
              const f = l.target ? l.madeToday / l.target : null;
              return (
                <Link prefetch={false} key={l.key} href={tracker(l.key, "all")} className="dash-row block">
                  <div className="flex items-baseline gap-2 text-sm">
                    <span className="font-semibold" style={{ color: LINE_INK[l.key] }}>{l.name}</span>
                    <span className="ms-auto tabnum"><b>{fmt(l.madeToday)}</b> <span className="text-muted">of {fmt(l.target)} a day</span></span>
                    <span className={`tabnum font-bold ${f !== null && f >= 1 ? "text-ok-fg" : f !== null && f < 0.5 ? "text-bad-fg" : ""}`}>{formatPercent(f)}</span>
                  </div>
                  <Meter value={f ?? 0} mark={1 / Math.max(1, f ?? 1) } color={LINE_COLOR[l.key]} className="mt-1" />
                  <div className="text-label text-muted tabnum mt-0.5">Day {fmt(l.madeDay)} · Night {fmt(l.madeNight)}</div>
                </Link>
              );
            })}
          </div>
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="MOs by status" sub={scope}>
          <Bars rows={v.lines.filter((l) => !l.none).map((l) => ({ label: l.name, href: tracker(l.key, "all"), parts: [
            { n: l.finished, name: "Completed", color: "var(--ok-fg)" }, { n: l.inProgress, name: "In progress", color: "var(--viz-2)" }, { n: l.delayed, name: "Delayed", color: "var(--bad-fg)" }] }))} />
        </Section>
        <Section title="Units done vs remaining" sub={scope}>
          <Bars rows={v.lines.filter((l) => !l.none).map((l) => ({ label: l.name, href: tracker(l.key, "all"), parts: [
            { n: l.done, name: "Done", color: LINE_COLOR[l.key] }, { n: l.remaining, name: "Remaining", color: "var(--border-strong)" }] }))} />
        </Section>
        <Section title="Pieces per stage" sub={`${dayName} · Day vs Night`}>
          <Bars rows={DAY_STEPS.map(([s]) => ({ label: s, href: dayLog, parts: [
            { n: v.day.pcsDay[s], name: "Day", color: "var(--viz-5)" }, { n: v.day.pcsNight[s], name: "Night", color: "var(--viz-4)" }] }))} />
        </Section>
      </div>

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
          <Table head={["MO", "SOI", "Line", "Planned", "Done", "Left", "Due", "Days late", "Achieved", "Why late", "Still open"]}>
            {v.delayed.map((d, i) => {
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
    </DashFrame>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-2" aria-label={title}>
      <h2 className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold">{title}{sub && <span className="text-xs font-normal text-muted">{sub}</span>}</h2>
      {children}
    </section>
  );
}

function Tile({ href, label, value, sub, tone, meter, color, alert }: { href?: string; label: string; value: string; sub: string; tone?: "ok" | "bad"; meter?: number | null; color?: string; alert?: string }) {
  const body = <>
    <div className="text-xs text-muted">{label}</div>
    <div className={`kpi-value ${tone === "bad" ? "text-bad-fg" : tone === "ok" ? "text-ok-fg" : ""}`}>{value}</div>
    {meter !== undefined && <Meter value={meter ?? 0} color={color} size="sm" className="mt-1" />}
    <div className="mt-0.5 line-clamp-2 text-label text-muted">{sub}</div>
    {alert && <div className="mt-0.5 flex items-start gap-1 text-label font-semibold text-bad-fg"><AlertTriangle size={12} aria-hidden className="mt-px shrink-0" />{alert}</div>}
  </>;
  const title = `${label}: ${value} · ${sub}${alert ? ` · ${alert}` : ""}`;
  return href ? <Link prefetch={false} href={href} className="kpi dash-tile block" title={title}>{body}</Link> : <div className="kpi" title={title}>{body}</div>;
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
    <div className="space-y-3 rounded-card border p-3">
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

