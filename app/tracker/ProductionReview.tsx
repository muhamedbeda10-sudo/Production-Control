import { notFound } from "next/navigation";
import { getActiveLine } from "@/lib/server/line";
import { getCurrentUser, guardTab, hiddenTabsOf } from "@/lib/server/auth";
import { userCan } from "@/lib/server/access";
import { engineTracker } from "@/lib/server/tracking";
import { canSeePath, trackerPartsSeen } from "@/lib/domain/tabs";
import { kitOrders, paperReview, reconciliation } from "@/lib/tracking/readiness";
import { TableEmpty } from "@/components/DataTable";
import { KitReview } from "@/components/KitReview";

export async function ProductionReview({ quality }: { quality: boolean }) {
  const line = await getActiveLine();
  await guardTab("/tracker",line);
  const user = await getCurrentUser();
  if (!user || !userCan(user,"tracker.read",line)) notFound();
  const hidden = hiddenTabsOf(user);
  const run = await engineTracker();
  if (!run) return <TableEmpty framed title="No production data yet" hint="Load the plan and production papers first." />;
  const orders = kitOrders(run,line,trackerPartsSeen(hidden,line).delivered);
  const log = quality && userCan(user,"log.read",line);
  const dash = run.dashboard.find(d=>d.key===(line==="TR"?"TX":line));
  const mismatch = quality && dash && userCan(user,"report.read") && canSeePath(hidden,"/trace",line)
    ? reconciliation(run,line,dash) : null;
  return <>
    {mismatch && <p className={mismatch.length?"text-warn-fg text-sm mb-2":"text-muted text-xs mb-2"}>{mismatch.join(" · ") || "Planned and completed totals match across Dashboard, Plan Tracker and Trace for their respective scopes."}</p>}
    <KitReview line={line} quality={quality} account={user.id}
    orders={orders.filter(o => quality ? o.issues.length > 0 : o.open)}
    papers={log ? paperReview(run.log,run.checks,line) : []}
    canEdit={userCan(user,"partsMap.edit",line) && canSeePath(hidden,"/admin/library")}
    trace={canSeePath(hidden,"/trace",line)} countedTo={run.countedTo} /></>;
}
