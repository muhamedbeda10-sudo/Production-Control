import { aiImportsOn } from "@/lib/server/aiImports";
import { getCurrentUser, guardTab, denyScreen } from "@/lib/server/auth";
import { prisma } from "@/lib/db";
import { weeklyRegistryRows } from "@/lib/domain/registryView";
import { engineTracker } from "@/lib/server/tracking";
import { sheetOrderRows } from "@/lib/tracking/oldTracker";
import { toISODate } from "@/lib/domain/dates";
import { PageHead } from "@/components/ui";
import { RecordedHistoryButton } from "@/components/RecordedHistoryButton";
import { PlanImportBox } from "@/components/PlanImport";
import { getCurrentPlanNo, getPlanNos } from "@/lib/server/data";
import { OrdersTable } from "@/components/OrdersTable";
import { WeeklyPlanRegistry } from "@/components/WeeklyPlanRegistry";
import { PlanViewToggle } from "@/components/PlanViewToggle";
import { LinePicker } from "@/components/LinePicker";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { getActiveLine } from "@/lib/server/line";

export const dynamic = "force-dynamic";

// The Orders Registry, read only: the monthly plans' orders of the line on
// screen (the tracking engine's plans — they come in on the Plan Tracker), or,
// on the Weekly view, one weekly delivery schedule day by day with the box that
// imports it (the planner's demand and due dates; read by the AI).
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ view?: string; plan?: string }> }) {
  await guardTab("/orders");
  // admin-only page: invisible in the nav for others, and a direct URL bounces
  const me = await getCurrentUser();
  if (!me?.isAdmin) denyScreen("/orders");
  const sp = await searchParams;

  if (sp.view === "weekly") {
    // the weekly delivery schedule is the transformers' — whatever line the page was on (read side by side, #291)
    const [plans, current, ai] = await Promise.all([getPlanNos(), getCurrentPlanNo(), aiImportsOn(me)]);
    const asked = Number(sp.plan);
    const planNo = plans.includes(asked) ? asked : current !== null && plans.includes(current) ? current : plans[0] ?? null;
    const [plan, orders, schedules] = planNo === null ? [null, [], []] : await Promise.all([
      prisma.plan.findUnique({ where: { planNo }, select: { startDate: true } }),
      prisma.planOrder.findMany({ where: { planNo }, orderBy: { id: "asc" } }),
      prisma.planSchedule.findMany({ where: { planNo }, select: { mo: true, item: true, ovenDate: true, qty: true } }),
    ]);
    const startISO = plan ? toISODate(plan.startDate) : null;
    const rows = startISO ? weeklyRegistryRows(orders, schedules.map((s) => ({ mo: s.mo, item: s.item, ovenDateISO: toISODate(s.ovenDate), qty: s.qty })), startISO) : [];
    return (
      <div className="space-y-6">
        {/* a memory of its own, so the monthly orders' filters never land here (and back) */}
        <RememberLastVisit storageKey="orders:weekly" view="weekly" />
        <PageHead title="Orders Registry" sub={planNo === null ? "Weekly plan · none imported yet" : `Weekly plan ${planNo} · ${rows.length} lines`} />
        <PlanImportBox weeklyPlans={plans} ai={ai} />
        <div>
          <WeeklyPlanRegistry rows={rows} planNo={planNo} startISO={startISO} plans={plans} current={current} />
        </div>
      </div>
    );
  }

  // one product line at a time — the switch in the orders' bar decides which. The monthly orders are the sheet's
  // plans (the Plan Tracker's rows, read only); the monthly import is gone from here (D219: monthly file or one
  // order on the Plan Tracker), so the box on the Weekly view takes the weekly plan alone.
  const [line, tracker] = await Promise.all([getActiveLine(), engineTracker().catch(() => null)]);
  const rows = tracker ? sheetOrderRows(tracker, line) : [];
  const totalQty = rows.reduce((s, o) => s + o.planQty, 0);

  return (
    <div className="space-y-6">
      <RememberLastVisit storageKey="orders:last" keepLine />
      <PageHead title="Orders Registry" sub={`Monthly plans · ${rows.length} orders · ${totalQty} pcs planned`} />
      <div>
        <OrdersTable
          line={line}
          lineSwitch={<><PlanViewToggle value="monthly" basePath="/orders" /><LinePicker mode="route" /></>}
          rows={rows}
          actions={<RecordedHistoryButton query="plans=1" title="Plan orders" label="Plan changes" />}
        />
      </div>
    </div>
  );
}
