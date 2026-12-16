import Link from "next/link";
import { Eye, FileSpreadsheet, FileText, Monitor, Send } from "lucide-react";
import { guardTab } from "@/lib/server/auth";
import { listReports } from "@/lib/server/reports/store";
import { DASHBOARD_SLUG, REPORT_KIND_LABEL } from "@/lib/domain/reports/spec";
import { formatDateTime } from "@/lib/domain/format";
import { PageHead } from "@/components/ui";
import { SectionCard } from "@/components/primitives";
import { TableEmpty } from "@/components/DataTable";

// The reports' catalog (#953, Beda 16-12): a card per report with what it is for, who it is for and how it is used
// (followed on screen, sent as Excel by Beda himself, or both: the definition's about / audience / kind, set through the
// API), its pages and its last change; from it a report opens, its Excel file is previewed or downloaded.

export const dynamic = "force-dynamic";
export const metadata = { title: "Catalog — Reports — ATC" };

const KIND_ICON = { follow: Monitor, send: Send, both: FileText } as const;

export default async function ReportCatalogPage() {
  await guardTab("/reports");
  const reports = await listReports();
  return (
    <>
      <PageHead title="Reports catalog" />
      {reports.length === 0 ? <TableEmpty framed title="No report yet" hint="A report is added through the API (propose_report)." /> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {reports.map((r) => {
            // the Dashboard (#960) opens on its own entry and has no Excel file
            const board = r.slug === DASHBOARD_SLUG, open = board ? "/dashboard" : `/reports/${r.slug}`;
            const kind = board ? "follow" : r.spec?.kind ?? "both", Icon = KIND_ICON[kind];
            return (
              <SectionCard key={r.slug} title={<Link className="link" href={open}>{r.title}</Link>}
                end={<span className="inline-flex items-center gap-1 text-xs text-muted"><Icon size={14} aria-hidden /> {REPORT_KIND_LABEL[kind]}</span>}>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-muted">Purpose</dt><dd>{r.spec?.about || <span className="text-muted">Not written yet</span>}</dd>
                  <dt className="text-muted">For</dt><dd>{r.spec?.audience || <span className="text-muted">Not written yet</span>}</dd>
                  <dt className="text-muted">Pages</dt><dd>{r.spec ? `${r.spec.pages.length}: ${r.spec.pages.map((p) => p.title).join(", ")}` : <span className="text-bad-fg">Its definition no longer passes the check</span>}</dd>
                  {r.spec?.variants?.length ? <><dt className="text-muted">Files</dt><dd>{["Whole file", ...r.spec.variants.map((v) => v.name)].join(", ")}</dd></> : null}
                  <dt className="text-muted">Changed</dt><dd>{formatDateTime(r.updatedAt)}{r.updatedBy ? ` by ${r.updatedBy}` : ""}</dd>
                </dl>
                {r.spec && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    <Link className="btn btn-ghost btn-sm" href={open}><Monitor size={15} aria-hidden /> Open</Link>
                    {!board && <><Link className="btn btn-ghost btn-sm" href={`/reports/${r.slug}/excel`}><Eye size={15} aria-hidden /> Preview Excel</Link>
                    <a className="btn btn-ghost btn-sm" href={`/api/reports/run/${r.slug}`} download><FileSpreadsheet size={15} className="text-ok-fg" aria-hidden /> Download</a></>}
                  </div>
                )}
              </SectionCard>
            );
          })}
        </div>
      )}
    </>
  );
}
