import { LvWorklistPage } from "@/components/LvWorklistPage";
import { guardTab } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

// The panels' first stage — recorded on the LV Plan Tracker; what it finishes
// goes down to Bending's page. A transformer has no punching worklist, so
// this page always shows the panels.
export default async function PunchingWorklistPage() {
  await guardTab("/worklist/punching");
  return <LvWorklistPage stage="Punching" />;
}
