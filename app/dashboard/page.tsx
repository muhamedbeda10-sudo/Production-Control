import { guardTab } from "@/lib/server/auth";
import { getReport } from "@/lib/server/reports/store";
import { DASHBOARD_SLUG } from "@/lib/domain/reports/spec";
import { redirect } from "next/navigation";
import { ReportScreen } from "@/components/report/ReportScreen";

// The Dashboard (#960, Beda 16-12): a look at today in seconds (each line's output against its target, what is late or
// at risk, what stopped, the machine stops, the papers missing), a menu entry of its own beside Reports. It is the report
// `dashboard`, a definition kept as data and changed through the API with no release, drawn as Reports draws a report;
// it has no Excel file (Reports are for the period, the review and the file).

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard — ATC" };
type Search = Record<string, string | string[] | undefined>;

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Search> }) {
  await guardTab("/dashboard");
  const [sp, report] = await Promise.all([searchParams, getReport(DASHBOARD_SLUG)]);
  // no definition (not added yet, or removed through the API): the app still lands on a working screen
  if (!report) redirect("/reports");
  return <ReportScreen slug={DASHBOARD_SLUG} sp={sp} dashboard />;
}
