import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { PageHead } from "@/components/ui";
import { ViewTabs } from "@/components/ViewTabs";
import { ENTRY_FACES } from "@/lib/domain/appNav";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { ClosedOnErp } from "@/components/flow/ClosedOnErp";

export const metadata = { title: "Closed dashboard — ATC" };
export const dynamic = "force-dynamic";

/** The Closed dashboard: what was closed on the ERP (components/flow/ClosedOnErp.tsx). */
export default async function ClosedDashboardPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string; basis?: string }> }) {
  await guardTab("/dashboards/closeout");
  if (!(await getCurrentUser())) redirect("/login");
  return (
    <div className="space-y-3">
      <RememberLastVisit storageKey="dashboards:closeout" />
      <PageHead title="Closed dashboard" sub="What was closed on the ERP · both lines" />
      <ViewTabs faces={ENTRY_FACES.closing} label="Closing" />
      <ClosedOnErp sp={await searchParams} path="/dashboards/closeout" />
    </div>
  );
}
