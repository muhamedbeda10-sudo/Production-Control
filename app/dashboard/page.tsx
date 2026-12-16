import { guardTab } from "@/lib/server/auth";
import { getReport } from "@/lib/server/reports/store";
import { DASHBOARD_SLUG } from "@/lib/domain/reports/spec";
import { PageHead } from "@/components/ui";
import { TableEmpty } from "@/components/DataTable";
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
  if (!report) return <><PageHead title="Dashboard" /><TableEmpty framed title="No dashboard yet" hint="The Dashboard is the report dashboard, added through the API (propose_report)." /></>;
  return <ReportScreen slug={DASHBOARD_SLUG} sp={sp} dashboard />;
}
