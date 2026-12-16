import { presetLinks } from "@/lib/domain/reports/presets";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type CSSProperties } from "react";
import { Info } from "lucide-react";
import { getCurrentUser } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { listReports } from "@/lib/server/reports/store";
import { specFor } from "@/lib/domain/reports/output";
import { ctxOf, reportArgs, sectionView, sliceChoices, type ReportArgs } from "@/lib/server/reports/view";
import { scopeOf } from "@/lib/server/reports/export";
import type { Ctx } from "@/lib/domain/reports/template";
import { DASHBOARD_SLUG, type SectionSpec } from "@/lib/domain/reports/spec";
import { formatPeriod } from "@/lib/domain/dateSlicer";
import { formatDate, formatDateTime } from "@/lib/domain/format";
import { fill } from "@/lib/domain/reports/template";
import { PageHead } from "@/components/ui";
import { Segmented } from "@/components/primitives";
import { TableEmpty } from "@/components/DataTable";
import { PrintHeader } from "@/components/PrintHeader";
import { ReportFrame } from "@/components/report/ReportFrame";
import { ReportBar } from "@/components/report/ReportBar";
import { ReportActions } from "@/components/report/ReportActions";
import { BlockBody } from "@/components/report/ReportBlocks";
import { SectionTabs } from "@/components/report/SectionTabs";
import { accentColor } from "@/components/report/ReportCell";

// Reports (ADR 0107, #802, Beda 15-12): one tab per report, each a definition kept as data (lib/server/reports/store.ts)
// and run by the one runner. The page draws its shell at once and each section under its own Suspense, so the fast
// figures show first; Excel is the server's file of every page, PDF the page printed.

type Search = Record<string, string | string[] | undefined>;

const SPAN: Record<number, string> = { 1: "xl:col-span-1", 2: "xl:col-span-2", 3: "xl:col-span-3", 4: "xl:col-span-4", 5: "xl:col-span-5" };
const COLS: Record<number, string> = { 1: "", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3" };

/** One report on screen: a tab of Reports (`/reports/<slug>`), or the Dashboard (`/dashboard`, #960: the report
 *  `dashboard` as a menu entry of its own, a look at today with no Excel file). The caller guards the screen. */
export async function ReportScreen({ slug, sp, dashboard = false }: { slug: string; sp: Search; dashboard?: boolean }) {
  const [all, user] = await Promise.all([listReports(), getCurrentUser()]);
  const report = all.find((r) => r.slug === slug);
  if (!report) notFound();
  const title = dashboard ? "Dashboard" : "Reports";
  const base = dashboard ? "/dashboard" : `/reports/${slug}`;
  // the Dashboard is a menu entry of its own (#960): never one of Reports' picks
  const reports = dashboard ? [] : all.filter((r) => r.slug !== DASHBOARD_SLUG);
  // the reports to pick from: a tab row only where the bar is not drawn (a report that cannot be shown); else the
  // bar's first dropdown, so the page keeps ONE row of tabs, its own pages (#864)
  const picks = reports.map((r) => ({ value: r.slug, label: r.title }));
  const tabs = reports.length > 1 && <Segmented tabs label="Reports" value={slug} scroll={false} className="no-print" options={reports.map((r) => ({ value: r.slug, label: r.title, href: `/reports/${r.slug}` }))} />;
  if (!report.spec) {
    return (
      <>
        <PageHead title={title} />
        {tabs}
        <TableEmpty framed title={`${report.title} cannot be shown`} hint={`Its definition no longer passes the check: ${report.errors.slice(0, 3).join(" · ")}`} />
      </>
    );
  }
  const spec = specFor(report.spec, "screen");
  const args = await reportArgs(spec, sp);
  if (!args) return <><PageHead title={title} />{tabs}<TableEmpty framed title="No production data yet" hint="The recorded production and the plans could not be loaded." /></>;
  const asked = typeof sp.page === "string" ? sp.page : "";
  const page = spec.pages.find((p) => p.id === asked) ?? spec.pages[0];
  const ctx = ctxOf(args, slug, page.id);
  const offers = spec.filters.map((f) => f.kind);
  const value = { day: args.day, from: args.from, to: args.to, shift: args.shift, month: args.month ?? "", line: args.line ?? "" };
  const newest = args.days[0] ?? "";
  const defaults = { ...value, day: newest, shift: (spec.filters.find((f) => f.kind === "shift")?.default ?? "full") as ReportArgs["shift"], month: "", line: "" };
  const query = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const scope = offers.includes("period") ? formatPeriod(args.from, args.to) : formatDate(args.day);
  const canNote = !!user && userCan(user, "report.delays");
  const slicers = await sliceChoices(spec, args);
  return (
    <ReportFrame>
      <PrintHeader title={`${report.title} — ${scope}`} stamped />
      <PageHead title={title} actions={<>
        {args.importedAt && <span className="text-xs text-muted max-md:hidden" title="When the data last changed">Updated {formatDateTime(args.importedAt)}</span>}
        <ReportActions {...(dashboard ? {} : { excelHref: `/api/reports/run/${slug}${query.size ? `?${query}` : ""}`, previewHref: `/reports/${slug}/excel${query.size ? `?${query}` : ""}` })}
          scope={((s) => [s.scope, ...s.filters].join(" · "))(scopeOf(args, offers.includes("period")))}
          pages={spec.pages.map((p) => p.title)} page={page.title} />
      </>}>
        <ReportBar reports={picks} report={slug} offers={offers} days={args.days} today={args.today} months={args.months} value={value} defaults={defaults} slicers={slicers} presets={presetLinks(spec, slug, args.today)} />
      </PageHead>
      {spec.pages.length > 1 && (
        <Segmented tabs label={`${report.title} pages`} value={page.id} scroll={false} className="no-print"
          options={spec.pages.map((p) => { const q = new URLSearchParams(query); q.set("page", p.id); return { value: p.id, label: p.title, href: `${base}?${q}` }; })} />
      )}
      {args.missingDay ? (
        <TableEmpty framed title={`No production recorded on ${formatDate(args.missingDay)}`} hint="Choose a marked day on the timeline or return to the last recorded day."
          action={<Link className="btn btn-primary" href={`${base}?${new URLSearchParams({ ...Object.fromEntries(query), day: newest })}`}>View {formatDate(newest)}</Link>} />
      ) : (
        <>
          {offers.includes("day") && args.day !== args.today && spec.pages.some((p) => p.sections.some((s) => s.blocks.some((b) => "query" in b && b.query.source === "delivery"))) && (
            <p className="flex items-start gap-1.5 text-xs text-muted" role="note">
              <Info size={14} className="shrink-0 mt-0.5" aria-hidden />
              Reviewing {formatDate(args.day)}: every figure is that day&apos;s, except the readings marked Now, which are as of today ({formatDate(args.today)}).
            </p>
          )}
          <div className="grid gap-4 xl:grid-cols-5">
            {page.sections.map((s, i) => (
              <section key={i} id={s.id} className={`dash-section min-w-0 space-y-2 scroll-mt-24 col-span-full ${SPAN[s.span ?? 5]} ${s.frame ? "report-frame" : ""}`}
                style={s.accent ? { "--section-accent": accentColor(s.accent) } as CSSProperties : undefined} aria-label={s.title ? fill(s.title, {}, ctx) : undefined}>
                {s.title && <h2 className={`flex flex-wrap items-baseline gap-x-3 ${s.accent ? "report-accent" : ""}`}>{fill(s.title, {}, ctx)}{s.note && <span className="text-xs font-normal text-muted">{fill(s.note, {}, ctx)}</span>}</h2>}
                <Suspense fallback={<p className="text-xs text-muted">Working out {s.title ? fill(s.title, {}, ctx).toLowerCase() : "the figures"}…</p>}>
                  <SectionBody s={s} at={`${page.id}-${i + 1}`} args={args} ctx={ctx} canNote={canNote} />
                </Suspense>
              </section>
            ))}
          </div>
        </>
      )}
    </ReportFrame>
  );
}

async function SectionBody({ s, at, args, ctx, canNote }: { s: SectionSpec; at: string; args: ReportArgs; ctx: Ctx; canNote: boolean }) {
  const v = await sectionView(s, at, args, ctx);
  const tabs = [...new Set(v.views.flatMap((x) => (x.tab ? [x.tab] : [])))];
  return (
    <>
      {v.failed.length > 0 && <p className="text-xs font-semibold text-bad-fg" role="status">Could not be read: {v.failed.join(", ")}. Refresh the page in a minute.</p>}
      <div className={`grid gap-4 ${COLS[s.cols ?? 1]}`}>
        {v.views.map((view, i) => !view.tab && <BlockBody key={i} v={view} day={args.day} canNote={canNote} />)}
        {tabs.length > 0 && <SectionTabs label={v.title ?? "Views"} tabs={tabs}
          panels={tabs.map((t) => <div key={t} className={`grid gap-4 ${COLS[s.cols ?? 1]}`}>{v.views.map((view, i) => view.tab === t && <BlockBody key={i} v={view} day={args.day} canNote={canNote} />)}</div>)} />}
      </div>
    </>
  );
}
