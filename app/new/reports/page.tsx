import { redirect } from "next/navigation";
import { Empty, Page, PageHead } from "@/components/new/kit";
import { newHref } from "@/lib/domain/newPages";
import { guardTab } from "@/lib/server/auth";
import { listReports } from "@/lib/server/reports/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Report — ATC" };

/** Report opens on its first report (ADR 0107), with the filters it was asked with. */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await guardTab("/new/reports");
  const [first] = await listReports();
  if (!first) return <Page><PageHead title="Report" /><Empty title="No report yet">Ask Claude for one: a report is a definition kept in the app, added with no release.</Empty></Page>;
  const sp = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  redirect(newHref(`/reports/${first.slug}${sp.size ? `?${sp}` : ""}`));
}
