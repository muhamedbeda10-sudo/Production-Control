import { redirect } from "next/navigation";
import { getCurrentUser, guardTab, hasPerm } from "@/lib/server/auth";
import { getMachinePlan } from "@/lib/server/cutPlan";
import { MachinePlan } from "./MachinePlan";

export const metadata = { title: "Machine plan — ATC" };
export const dynamic = "force-dynamic";

// The Machine plan: the plan accepted in Planning on the plant's machines —
// each day, each machine, what it cuts (order, part, sheet) — ticked as it is
// cut. The pieces make complete units, which go to the Daily log; Planning
// reads them live, and what is not cut is the next plan's backlog.
export default async function CutPlanPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  await guardTab("/cutplan");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const { plan } = await searchParams;
  const data = await getMachinePlan(Number(plan) || null);
  // keyed by the plan: another plan opens on its own days and filters
  return <MachinePlan key={data.plan?.id ?? 0} data={data} canRecord={hasPerm(me, "cut.edit")} canImport={hasPerm(me, "cutplan.import")} />;
}
