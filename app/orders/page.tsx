import { aiImportsOn } from "@/lib/server/aiImports";
import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { prisma } from "@/lib/db";
import { orderRowOf, weeklyRegistryRows } from "@/lib/domain/registryView";
import { toISODate } from "@/lib/domain/dates";
import { PageHead } from "@/components/ui";
import { PlanImportBox } from "@/components/PlanImport";
import { getCurrentPlanNo, getPlanNos } from "@/lib/server/data";
import { OrdersTable } from "@/components/OrdersTable";
import { WeeklyPlanRegistry } from "@/components/WeeklyPlanRegistry";
import { PlanViewToggle } from "@/components/PlanViewToggle";
import { LineSwitch } from "@/components/LineSwitch";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { getActiveLine } from "@/lib/server/line";

export const dynamic = "force-dynamic";

// The Orders Registry: every plan imported (the box on top, read by the AI)
// and what came in — the monthly plans' orders of the line on screen, or,
// on the Weekly view, one weekly delivery schedule day by day.
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ view?: string; plan?: string }> }) {
  await guardTab("/orders");
  // admin-only page: invisible in the nav for others, and a direct URL bounces
  const me = await getCurrentUser();
  if (!me?.isAdmin) redirect("/");
  const sp = await searchParams;
  const plans = await getPlanNos();

  if (sp.view === "weekly") {
    // the weekly delivery schedule is the transformers' — whatever line the page was on
    const current = await getCurrentPlanNo();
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
        <RememberLastVisit storageKey="orders:last" />
        <PageHead title="Orders Registry" sub={planNo === null ? "Weekly plan · none imported yet" : `Weekly plan ${planNo} · ${rows.length} lines`} />
        <PlanImportBox weeklyPlans={plans} ai={aiImportsOn()} />
        <div>
          <WeeklyPlanRegistry rows={rows} planNo={planNo} startISO={startISO} plans={plans} current={current} />
        </div>
      </div>
    );
  }

  // one product line at a time — the switch in the orders' bar decides which
  const line = await getActiveLine();
  const orders = await prisma.masterOrder.findMany({ where: { line }, orderBy: [{ createdAt: "desc" }, { mo: "asc" }] });
  const totalQty = orders.reduce((s, o) => s + o.planQty, 0);

  return (
    <div className="space-y-6">
      <RememberLastVisit storageKey="orders:last" keepLine />
      <PageHead title="Orders Registry" sub={`Monthly plan · ${orders.length} orders · ${totalQty} pcs planned`} />
      {/* every plan comes in here — both lines' monthly plans and the weekly schedule (read by the AI only when AI_IMPORTS is on) */}
      <PlanImportBox weeklyPlans={plans} ai={aiImportsOn()} />
      <div>
        <OrdersTable
          line={line}
          lineSwitch={<><PlanViewToggle value="monthly" basePath="/orders" /><LineSwitch /></>}
          rows={orders.map(orderRowOf)}
        />
      </div>
    </div>
  );
}
