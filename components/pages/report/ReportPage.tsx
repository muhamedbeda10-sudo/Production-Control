import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { NewCounts } from "@/components/pages/NewCounts";
import { Empty, Failed, Loading, Page, PageHead, Section, Status } from "@/components/pages/kit";
import { ready } from "@/components/pages/opened";
import { formatPeriod } from "@/lib/domain/dateSlicer";
import { formatDate, formatDateTime, formatDayShort } from "@/lib/domain/format";
import { onRecordedDay } from "@/lib/domain/reports/days";
import { pageFilters, specFor } from "@/lib/domain/reports/output";
import { presetLinks } from "@/lib/domain/reports/presets";
import type { SectionSpec } from "@/lib/domain/reports/spec";
import { fill, type Ctx } from "@/lib/domain/reports/template";
import { userCan } from "@/lib/server/access";
import { getCurrentUser } from "@/lib/server/auth";
import { pageDay } from "@/lib/server/pageDay";
import { scopeOf } from "@/lib/server/reports/export";
import { figureDays } from "@/lib/server/reports/figureDays";
import { listReports } from "@/lib/server/reports/store";
import { ctxOf, reportArgs, sectionView, sliceChoices, type ReportArgs } from "@/lib/server/reports/view";
import { BeforeYouSend } from "./BeforeYouSend";
import { Block } from "./Blocks";
import { MissingDay, ReportBody, ReportFilters } from "./ReportFilters";
import { SectionSign } from "@/components/pages/PartSign";
import { SectionTabs } from "./SectionTabs";
import { accentColor } from "./look";

// Reports (ADR 0107) on Hadi (ADR 0134): one report each, a definition kept as data (lib/server/reports/store.ts) run by
// the one runner. A section that is ready within a moment opens with the page, a slow one follows under its own mark; Excel is the server's file of every page, PDF the page printed.

type Search = Record<string, string | string[] | undefined>;

/** One report on screen (`/reports/<slug>`). The caller guards the screen. */
export async function ReportPage({ slug, sp }: { slug: string; sp: Search }) {
  const [reports, user] = await Promise.all([listReports(), getCurrentUser()]);
  const report = reports.find((r) => r.slug === slug);
  if (!report) notFound();
  if (!report.spec) return <Page><PageHead title={report.title} named /><Failed title={`${report.title} cannot be shown`}>Its definition no longer passes the check: {report.errors.slice(0, 3).join(" · ")}</Failed></Page>;
  const spec = specFor(report.spec, "screen"), asked = await reportArgs(spec, sp), args = asked && onRecordedDay(asked);
  if (!args) return <Page><PageHead title={report.title} named /><Empty title="No production data yet">The recorded production and the plans could not be loaded.</Empty></Page>;
  // the picker keeps the day asked (`asked`), so its arrows step on from there; every figure reads `args`
  const page = spec.pages.find((p) => p.id === sp.page) ?? spec.pages[0], ctx = { ...ctxOf(args, slug, page.id), pages: spec.pages.map((p) => p.id).join(" ") };
  const offers = spec.filters.map((f) => f.kind), period = offers.includes("period"), dated = period || offers.includes("day");
  const query = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  // the bar offers only the filters that do something on this page (Beda 16-12)
  const shown = pageFilters(spec.filters, page);
  const [slicers, d, plain] = await Promise.all([sliceChoices({ ...spec, filters: shown }, args), pageDay({ day: args.day, shift: args.shift }), reportArgs(spec, {})]);
  const when = args.from !== args.to ? formatPeriod(args.from, args.to) : formatDayShort(args.day), scope = scopeOf(args, period);
  const canNote = !!user && userCan(user, "report.delays"), now = offers.includes("day") && args.day !== args.today && spec.pages.some((p) => p.sections.some((s) => s.blocks.some((b) => "query" in b && b.query?.source === "delivery")));
  // the last days behind the departments' figures: read while the page is drawn, never waited for
  const held = !args.missingDay && page.sections.some((s) => s.blocks.some((b) => "query" in b && b.query?.source === "departments"));
  const behind = held ? figureDays(args) : null;
  const titles = page.sections.map((s) => (s.title ? fill(s.title, {}, ctx) : ""));
  const [checks, ...bodies] = args.missingDay ? [] : await Promise.all([
    dated ? ready(BeforeYouSend({ day: args.day, shift: args.shift }), <Loading rows={4} label="Checking the day" />) : null,
    ...page.sections.map((s, i) => ready(SectionBody({ s, at: `${page.id}-${i + 1}`, args, ctx, canNote }), <Loading rows={4} label={`Working out ${titles[i] ? titles[i].toLowerCase() : "the figures"}`} />)),
  ]);
  return (
    <ReportBody behind={behind}>
      <NewCounts d={d} />
      <ReportFilters title={report.title} about={report.spec.about} slug={slug} reports={reports.map((r) => ({ value: r.slug, label: r.title }))}
        sub={`${asked && asked.to !== args.to ? `No production papers on ${formatDayShort(asked.to)}, so ${formatDayShort(args.day)} is shown. ` : ""}${[dated && `The file for ${when}`, args.importedAt && `updated ${formatDateTime(args.importedAt)}`].filter(Boolean).join(", ")}`}
        excel={`/api/reports/run/${slug}${query.size ? `?${query}` : ""}`} scope={[scope.scope, ...scope.filters].join(" · ")}
        offers={shown.map((f) => f.kind)} d={d} months={args.months} slicers={slicers} presets={presetLinks(spec, slug, args.today)}
        value={{ from: (asked ?? args).from, to: (asked ?? args).to, shift: args.shift, month: args.month ?? "", line: args.line ?? "" }} defaults={{ from: plain?.from ?? "", to: plain?.to ?? "", shift: plain?.shift ?? "full" }}
        page={page.id} pages={spec.pages.map((p) => { const q = new URLSearchParams(query); q.set("page", p.id); return { value: p.id, label: p.title, href: `/reports/${slug}?${q}` }; })} />
      {/* what is left before it is sent stands beside the first page; the other pages' tables take the whole width, and it follows them */}
      <div className="new-report" data-alone={!dated || args.missingDay || page !== spec.pages[0] ? "" : undefined}>
        <div className="new-report-sheet">
          {args.missingDay ? <MissingDay says={`No production is recorded on ${formatDate(args.missingDay)}.`} newest={args.days[0] ?? ""} word={`See ${formatDayShort(args.days[0] ?? args.day)}`} /> : <>
            {now && <p className="hd-muted" role="note">Every figure is of {formatDate(args.day)}, except the readings marked Now, which are of today ({formatDate(args.today)}).</p>}
            <div className="new-sections">
              {page.sections.map((s, i) => {
                const title = titles[i], body = bodies[i];
                return (
                  <div key={i} id={s.id} className="new-part" data-frame={s.frame || undefined} data-accent={s.accent ? "" : undefined}
                    style={{ "--span": s.span ?? 5, ...(s.accent ? { "--accent": accentColor(s.accent) } : {}) } as CSSProperties}>
                    {title && s.accent && <span className="part-title"><SectionSign line={s.accent} people={s.blocks.some((b) => "query" in b && b.query?.source === "deptAttendance")} /></span>}
                    {title ? <Section title={title} note={s.note ? fill(s.note, {}, ctx) : undefined}>{body}</Section> : body}
                  </div>);
              })}
            </div>
          </>}
        </div>
        {dated && !args.missingDay && <aside className="new-send hd-no-print">{checks}</aside>}
      </div>
    </ReportBody>
  );
}

async function SectionBody({ s, at, args, ctx, canNote }: { s: SectionSpec; at: string; args: ReportArgs; ctx: Ctx; canNote: boolean }) {
  const v = await sectionView(s, at, args, ctx), tabs = [...new Set(v.views.flatMap((x) => (x.tab ? [x.tab] : [])))];
  const blocks = (tab?: string) => <div className="new-blocks" data-cols={s.cols ?? 1}>{v.views.map((view, i) => view.tab === tab && <Block key={i} v={view} day={args.day} canNote={canNote} when={{ from: args.from, to: args.to }} />)}</div>;
  return (
    <>
      {v.failed.length > 0 && <Status tone="danger">Could not be read: {v.failed.join(", ")}. Refresh the page in a minute.</Status>}
      {blocks()}
      {tabs.length > 0 && <SectionTabs label={v.title ?? "Views"} tabs={tabs} panels={tabs.map((t) => <div key={t}>{blocks(t)}</div>)} />}
    </>
  );
}
