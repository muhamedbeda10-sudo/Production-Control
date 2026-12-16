import Link from "next/link";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { Suspense } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { getReport } from "@/lib/server/reports/store";
import { makeReportPreview } from "@/lib/server/reports/preview";
import { baseFrom } from "@/lib/server/reports/export";
import { PageHead } from "@/components/ui";
import { TableEmpty } from "@/components/DataTable";
import { Segmented } from "@/components/primitives";
import { ExcelPreview } from "@/components/report/ExcelPreview";

// A report's Excel file before it is downloaded (#953, Beda 16-12: he sends the files himself and looks at them first):
// the file is made once for the filters of the report's address and kept, shown sheet by sheet with the day's Report
// readiness, and Download hands back those same bytes.

export const dynamic = "force-dynamic";
type Search = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return { title: `Excel preview — ${(await params).slug} — Reports — ATC` };
}

export default async function ExcelPreviewPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Search> }) {
  await guardTab("/reports");
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const report = await getReport(slug);
  if (!report) notFound();
  const query = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const back = new URLSearchParams(query); back.delete("variant");
  const variants = report.spec?.variants ?? [];
  const asked = query.get("variant") ?? "";
  const variantHref = (id: string) => { const q = new URLSearchParams(query); if (id) q.set("variant", id); else q.delete("variant"); return `/reports/${slug}/excel?${q}`; };
  return (
    <>
      <PageHead title={`${report.title} — Excel preview`} actions={<Link className="btn btn-ghost btn-sm" href={`/reports/${slug}${back.size ? `?${back}` : ""}`}><ArrowLeft size={15} aria-hidden /> {report.title}</Link>}>
        {variants.length > 0 && <Segmented label="The file's variant" value={asked} options={[{ value: "", label: "Whole file", href: variantHref("") }, ...variants.map((v) => ({ value: v.id, label: v.name, href: variantHref(v.id) }))]} />}
      </PageHead>
      <Suspense fallback={<p className="text-muted text-center py-8">Making the Excel file…</p>}>
        <Preview slug={slug} sp={sp} />
      </Suspense>
    </>
  );
}

async function Preview({ slug, sp }: { slug: string; sp: Search }) {
  const user = await getCurrentUser();
  if (!user) notFound();
  const p = await makeReportPreview(user, slug, sp, baseFrom(await headers(), null));
  if (!p.ok) return <TableEmpty framed title="The file could not be made" hint={p.error} />;
  const blocked = p.readiness.filter((r) => r.level === "Blocked");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <a className="btn btn-primary btn-sm" href={`/api/reports/file/${p.file}?name=${encodeURIComponent(p.name)}`} download={p.name}
          title="This very file, as shown below: not made again">
          <Download size={15} aria-hidden /> Download {p.name}
        </a>
      </div>
      {/* the day's Report readiness (source checks, the tab's own): folded but for a Blocked day */}
      <details open={blocked.length > 0} className="text-sm">
        <summary className={`cursor-pointer font-semibold ${blocked.length ? "text-bad-fg" : p.readiness.length ? "text-warn-fg" : "text-ok-fg"}`}>
          {blocked.length ? "Blocked: do not send" : p.readiness.length ? "Needs review before sending" : "Ready to send"}
          {p.readiness.length > 0 && <span className="font-normal text-muted"> · {p.readiness.length} finding{p.readiness.length === 1 ? "" : "s"}</span>}
        </summary>
        {p.readiness.length > 0 && (
          <ul className="mt-1 space-y-1" aria-label="Report readiness">
            {p.readiness.map((r, i) => (
              <li key={i} className="flex flex-wrap gap-x-2">
                <span className={`font-semibold ${r.level === "Blocked" ? "text-bad-fg" : "text-warn-fg"}`}>{r.level}</span>
                <span className="text-muted">{r.source}</span>
                {r.href ? <Link className="link" href={r.href}>{r.what}</Link> : <span>{r.what}</span>}
              </li>
            ))}
          </ul>
        )}
      </details>
      <ExcelPreview key={p.file} file={p.file} sheets={p.sheets} />
    </div>
  );
}
