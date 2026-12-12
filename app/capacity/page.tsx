import { prisma } from "@/lib/db";
import { getCurrentUser, guardTab, hasPerm } from "@/lib/server/auth";
import { getDailyView, loadCapacityModel, todayISO } from "@/lib/server/capacity";
import { labourHoursPerDay, machineHoursPerDay, type SimResult } from "@/lib/domain/capacity";
import { CapacityScreen, type CapacityData } from "./CapacityScreen";

export const metadata = { title: "Capacity — ATC" };
export const dynamic = "force-dynamic";

// Capacity (Planning → Capacity, spec #119): what each stage can make a day
// against the daily targets, the bottleneck, open orders loaded before they
// are promised, and the setup every figure comes from — both lines.
export default async function CapacityPage() {
  await guardTab("/capacity");
  const me = (await getCurrentUser())!; // guardTab sent anyone signed out to the login
  const [daily, model, scenarios] = await Promise.all([
    getDailyView(null, null),
    loadCapacityModel(),
    prisma.capScenario.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const centerName = new Map(model.centers.map((c) => [c.id, c.name]));
  const data: CapacityData = {
    today: todayISO(),
    daily,
    centers: model.centers.map((c) => ({ id: c.id, name: c.name })),
    machines: model.machines.map((m) => ({ ...m, center: m.workCenterId ? (centerName.get(m.workCenterId) ?? "") : "Not placed", hoursPerDay: machineHoursPerDay(m) })),
    labour: model.labour.map((l) => ({ ...l, ...labourHoursPerDay(l) })),
    items: model.items,
    finMachines: model.fin?.machines ?? [],
    scenarios: scenarios.map((s) => {
      const r = (s.result ?? {}) as Partial<SimResult>;
      return {
        id: s.id, name: s.name, createdBy: s.createdBy, createdAt: s.createdAt.toISOString(), input: s.input,
        summary: { orders: r.orders?.length ?? 0, late: r.late?.length ?? 0, overflow: r.overflow?.length ?? 0, bottleneck: r.bottleneck?.label ?? null },
      };
    }),
  };
  return <CapacityScreen data={data} canManage={hasPerm(me, "capacity.manage")} />;
}
