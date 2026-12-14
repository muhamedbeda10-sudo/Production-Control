import { guardTab, getCurrentUser } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { managementReportOf } from "@/lib/server/managementReport";
import { kpisOf } from "@/lib/server/kpis";
import { KpiTable } from "@/components/dashboard/KpiTable";
import { PageHead } from "@/components/ui";
import { TableEmpty } from "@/components/DataTable";
import { ReportExcelButton } from "@/components/report/ReportExcelButton";
import { ManagementReportView } from "@/components/dashboard/ManagementReport";
import Link from "next/link";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";
import { formatDateTime } from "@/lib/domain/format";
import { timed } from "@/lib/server/timing";

// The Management report (Beda 12-12, spec #511): the report day as management asks for it, one row per MO of the three
// lines from the engine's figures; a delayed MO's delay reason, recovery plan and expected date typed on its row; the same
// rows as an Excel file to send.

export const dynamic = "force-dynamic";
export const metadata = { title: "Management report — ATC" };

const MANAGEMENT_FILE = "The report as an Excel file: a summary and one sheet per line, the same rows as this page, ready to send";

export default async function ManagementReportPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  await guardTab("/dashboard");
  const sp = await searchParams;
  const [view, user] = await Promise.all([timed("management", () => managementReportOf(sp.day)), getCurrentUser()]);
  if (!view) {
    return (
      <>
        <PageHead title="Management report" />
        <TableEmpty framed title="No production data yet" hint="The recorded production and the plans could not be loaded." />
      </>
    );
  }
  if (sp.day && parseISODate(sp.day) && view.day !== sp.day) {
    return (
      <>
        <PageHead title="Management report" />
        <TableEmpty framed title={`No production recorded on ${sp.day}`}
          action={<Link className="btn btn-primary" href="/dashboard/management">View last recorded day</Link>} />
      </>
    );
  }
  const canEdit = !!user && userCan(user, "report.delays");
  const kpis = await timed("kpis", () => kpisOf(view.day));
  return (
    <div className="space-y-4">
      <PageHead title="Management report" sub={`Report day ${view.day}`} actions={<>
        <span className="text-xs text-muted" title="When the data last changed">Updated {formatDateTime(view.importedAt)}</span>
        <ReportExcelButton day={view.day} path="/api/report/management" title={MANAGEMENT_FILE} />
      </>} />
      <ManagementReportView report={view.report} day={view.day} days={view.days} today={factoryDayISO(new Date())} canEdit={canEdit}
        kpis={kpis && <KpiTable periods={kpis} />} />
    </div>
  );
}
