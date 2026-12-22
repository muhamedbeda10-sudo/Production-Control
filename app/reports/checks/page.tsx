import Link from "next/link";
import { DataQualityView } from "@/components/DataQualityView";
import { DayBar } from "@/components/flow/DayBar";
import { TopCounts } from "@/components/flow/TopCounts";
import { dayHref } from "@/lib/domain/pageDay";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { dataQuality } from "@/lib/server/dataQuality";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Data quality — ATC" };
export const dynamic = "force-dynamic";

/** Report › every check (brief phase 4): what needs correcting in the records, each finding with where to correct it,
 *  read afresh from the inputs in force at each open. */
export default async function ChecksPage({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string }> }) {
  await guardTab("/reports/checks");
  const [user, dq, d] = await Promise.all([getCurrentUser(), timed("quality", () => dataQuality()), pageDay(await searchParams)]);
  return (
    <div className="fl-page">
      <DayBar d={d} />
      <TopCounts d={d} />
      <div className="fl-bar">
        <h1>Data quality</h1><span className="fl-muted">Everything in the records that needs correcting, all days</span>
        <span className="fl-end"><Link className="fl-link" href={dayHref("/reports", d)}>Back to the report</Link></span>
      </div>
      {dq ? <DataQualityView dq={dq} canAccept={!!user && userCan(user, "quality.accept")} /> : <p className="fl-muted">Nothing is recorded yet.</p>}
    </div>
  );
}
