import { redirect } from "next/navigation";
import { getCurrentUser, guardTab, hasPerm } from "@/lib/server/auth";
import { getMachinePlan } from "@/lib/server/cutPlan";
import { MachinePlan } from "./MachinePlan";
import { timed } from "@/lib/server/timing";

export const metadata = { title: "Machine plan — ATC" };
export const dynamic = "force-dynamic";

// The Machine plan: the plan accepted in Planning on the plant's machines —
// each day, each machine, what it cuts (order, part, sheet) — ticked as it is
// cut by the papers. The pieces make complete units; Planning
// reads them live, and what is not cut is the next plan's backlog.
export default async function CutPlanPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  await guardTab("/cutplan");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const { plan } = await searchParams;
  const data = await timed("machine-plan", () => getMachinePlan(Number(plan) || null));
  // keyed by the plan: another plan opens on its own days and filters
  return <MachinePlan key={data.plan?.id ?? 0} data={data} canImport={hasPerm(me, "cutplan.import")} />;
}
