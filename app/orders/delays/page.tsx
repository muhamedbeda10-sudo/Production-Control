import { DelaysView } from "@/components/DelaysView";
import { OrdersTabs } from "@/components/flow/OrdersTabs";
import { TopCounts } from "@/components/flow/TopCounts";
import { lineParam } from "@/lib/domain/lines";
import { userCan } from "@/lib/server/access";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { delaysView } from "@/lib/server/delays";
import { pageDay } from "@/lib/server/pageDay";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Delay notes — ATC" };
export const dynamic = "force-dynamic";

/** Orders › Delay notes (#1006, Beda 16-12: "what was late, why, and when it is expected"): every delay note ever typed,
 *  each with its MO as it stands now. */
export default async function DelaysPage({ searchParams }: { searchParams: Promise<{ on?: string }> }) {
  await guardTab("/orders/delays");
  const [user, view, d] = await Promise.all([getCurrentUser(), timed("delays", () => delaysView()), pageDay({})]);
  return (
    <div className="fl-page">
      <TopCounts d={d} />
      <div className="fl-bar"><h1>Orders</h1><OrdersTabs here="delays" line={lineParam((await searchParams).on)} /></div>
      <DelaysView rows={view.rows} day={view.day} canNote={!!user && userCan(user, "report.delays")} />
    </div>
  );
}
