import { redirect } from "next/navigation";
import { guardTab } from "@/lib/server/auth";
import { listReports } from "@/lib/server/reports/store";
import { DASHBOARD_SLUG } from "@/lib/domain/reports/spec";
import { PageHead } from "@/components/ui";
import { TableEmpty } from "@/components/DataTable";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports — ATC" };

/** Reports opens on its first tab (ADR 0107), with the filters it was asked with. */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await guardTab("/reports");
  const first = (await listReports()).find((r) => r.slug !== DASHBOARD_SLUG);
  if (!first) return <><PageHead title="Reports" /><TableEmpty framed title="No report yet" hint="A report is added through the API (propose_report)." /></>;
  const sp = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  redirect(`/reports/${first.slug}${sp.size ? `?${sp}` : ""}`);
}
