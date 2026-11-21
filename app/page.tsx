import { LayoutDashboard } from "lucide-react";
import { guardTab } from "@/lib/server/auth";
import { PageHead } from "@/components/ui";
import { EmptyState } from "@/components/primitives";

export const dynamic = "force-dynamic";

// Dashboards tab: the home page. The old Planning & Production dashboard (the
// weekly plan's cockpit, the panels' month, the floor's figures and the bar's
// popups) was taken off to be built again from scratch — the figures behind it
// stay on the server for the assistant's tools.
export default async function Home() {
  await guardTab("/");
  return (
    <div className="space-y-3">
      <PageHead title="Dashboard" />
      <EmptyState icon={<LayoutDashboard size={22} aria-hidden />} title="The dashboard is being rebuilt" hint="It will come back here, built from scratch." />
    </div>
  );
}
