import { notFound } from "next/navigation";
import { getActiveLine } from "@/lib/server/line";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { engineTracker } from "@/lib/server/tracking";
import { canSeePath, trackerPartsSeen } from "@/lib/domain/tabs";
import { kitOrders } from "@/lib/tracking/readiness";
import { TableEmpty } from "@/components/DataTable";
import { KitReview } from "@/components/KitReview";

// Assembly readiness: the open orders' kits. The orders' and papers' checks are on Log › Data quality (#716).
export async function ProductionReview() {
  const line = await getActiveLine();
  await guardTab("/tracker",line);
  const user = await getCurrentUser();
  if (!user || !userCan(user,"tracker.read",line)) notFound();
  const hidden = hiddenTabsOf(user);
  const run = await engineTracker();
  if (!run) return <TableEmpty framed title="No production data yet" hint="Load the plan and production papers first." />;
  const orders = kitOrders(run,line,trackerPartsSeen(hidden,line).delivered);
  return <KitReview line={line} account={user.id} orders={orders.filter(o => o.open)}
    trace={canSeePath(hidden,"/trace",line)} countedTo={run.countedTo} />;
}
