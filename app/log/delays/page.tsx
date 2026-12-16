import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { delaysView } from "@/lib/server/delays";
import { PageHead } from "@/components/ui";
import { DelaysView } from "@/components/DelaysView";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Delays — ATC" };
export const dynamic = "force-dynamic";

// The delays as a record (#1006, Beda 16-12: "a record of its own, apart from the reports: what was late, why, and when
// it is expected"): every delay note ever typed, each with its MO as it stands now.
export default async function DelaysPage() {
  await guardTab("/log");
  const user = await getCurrentUser();
  const view = await timed("delays", () => delaysView());
  return (
    <div className="space-y-3">
      <PageHead title="Delays" sub="Every delay noted: why, the day expected, and how late the MO ran" />
      <DelaysView rows={view.rows} day={view.day} canNote={!!user && userCan(user, "report.delays")} />
    </div>
  );
}
