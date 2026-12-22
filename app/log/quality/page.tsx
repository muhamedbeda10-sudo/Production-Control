import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { dataQuality } from "@/lib/server/dataQuality";
import { PageHead } from "@/components/ui";
import { DataQualityView } from "@/components/DataQualityView";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Data quality — ATC" };
export const dynamic = "force-dynamic";

// Data quality (brief phase 4): what needs correcting in the records, each issue with where to correct it, taken
// afresh from the inputs in force at each open.
export default async function DataQualityPage() {
  await guardTab("/log");
  const [user, dq] = await Promise.all([getCurrentUser(), timed("quality", () => dataQuality())]);
  return (
    <div className="space-y-3">
      <PageHead title="Data quality" sub="What needs correcting in the records, and where: papers, attendance, MTR, parts maps, and the engine's own checks" />
      {dq ? <DataQualityView dq={dq} canAccept={!!user && userCan(user, "quality.accept")} /> : <p className="text-muted">Nothing is recorded yet.</p>}
    </div>
  );
}
