import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { DashboardLayoutProvider } from "@/components/DashboardLayout";
import { dashboardLayoutFor } from "@/components/CustomChart";
import { PageHead } from "@/components/ui";
import { getMaterialDashboard } from "@/lib/server/fabAnalytics";
import { loadOrNull } from "@/lib/server/dashboards";
import { materialRequest } from "@/lib/domain/materialDashboard";
import { LINE_LABEL, MATERIAL_LINE } from "@/lib/domain/lines";
import { FabAnalyticsView, MaterialDashboardBar } from "@/components/FabAnalyticsView";
import { LoadFailed } from "@/components/DataTable";
import { RememberLastVisit } from "@/components/RememberLastVisit";

export const metadata = { title: "Material dashboard — ATC" };
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

// The material dashboard, in the Dashboards tab: what the BOM needs, what the
// nesting took and how much of it the data covers, on the current sheet
// (Now) — for the transformers (the LV panels consume as their BOM says and
// keep no material sheet) — broken down by ?by= and narrowed by material,
// thickness, size, part, MO and SOI. Seen with the
// Material dashboard screen (its tab id "analytics"); read-only. The machines'
// sheets are on the Floor, the store's balance in Material → Physical.
export default async function MaterialDashboardPage({ searchParams }: { searchParams: Promise<Search> }) {
  await guardTab("/dashboards/material");
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const sp = await searchParams;
  const req = materialRequest(sp);
  const line = MATERIAL_LINE; // the panels keep no material sheet
  const [a, dash] = await Promise.all([
    loadOrNull("material", "the material dashboard", getMaterialDashboard(req, line)),
    // the page as the assistant arranged it, its own charts read as this person (streamed)
    dashboardLayoutFor("material", me, { line }),
  ]);


  return (
    <DashboardLayoutProvider {...dash}>
    <div className="space-y-3">
      <RememberLastVisit storageKey="dashboards:material" />
      <PageHead title="Material" sub={`Dashboard · ${LINE_LABEL[line]}: BOM need, nesting and data coverage`} />
      <MaterialDashboardBar req={req} line={line} a={a} />
      {a ? <FabAnalyticsView a={a} req={req} line={line} /> : <LoadFailed what="The material dashboard" />}
    </div>
    </DashboardLayoutProvider>
  );
}
