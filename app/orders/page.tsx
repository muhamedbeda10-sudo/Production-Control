import { ClipboardList } from "lucide-react";
import { EmptyState } from "@/components/primitives";
import { DayBar } from "@/components/flow/DayBar";
import { TopCounts } from "@/components/flow/TopCounts";
import { OrderBoardView } from "@/components/flow/OrderBoardView";
import { MtrNote, UnplacedShotNote } from "@/components/MtrNote";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { getActiveLine } from "@/lib/server/line";
import { ordersFeed } from "@/lib/server/orderBoard";
import { pageDay } from "@/lib/server/pageDay";
import { trackerPartsSeen } from "@/lib/domain/tabs";

export const dynamic = "force-dynamic";

/** Orders (#1256): a line's open orders by the station each one waits at, one row an order, one cell a component. */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string; closed?: string }> }) {
  const line = await getActiveLine();
  await guardTab("/orders", line);
  const sp = await searchParams, d = await pageDay(sp), user = await getCurrentUser();
  const withClosed = sp.closed === "1";
  const feed = await ordersFeed(line, d.day, { withClosed, delivered: trackerPartsSeen(hiddenTabsOf(user), line).delivered });
  return (
    <div className="fl-page">
      <DayBar d={d} /><TopCounts d={d} />
      {!feed ? <EmptyState icon={ClipboardList} title="No tracking data yet" hint="The orders show once the plans are in." /> : (
        <OrderBoardView board={feed.board} d={d} account={user?.id ?? 0} focus={feed.focus} closed={feed.closed} hasClosed={withClosed}
          notes={line === "TR" && <><MtrNote mtrTo={feed.mtrTo} papersTo={feed.papersTo} countedTo={feed.countedTo} /><UnplacedShotNote unplaced={feed.shotUnplaced} /></>} />
      )}
    </div>
  );
}
