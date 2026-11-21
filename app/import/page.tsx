import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { PageHead, ReadingColumn } from "@/components/ui";
import { PlanImport } from "@/components/PlanImport";
import { getPlanNos } from "@/lib/server/data";

export const metadata = { title: "Plan import — ATC" };
export const dynamic = "force-dynamic";

// Every plan is imported here — the two lines' monthly plans and the
// transformers' weekly delivery schedule — read by the AI (components/PlanImport.tsx).
export default async function ImportPage() {
  await guardTab("/import");
  // admin-only page: invisible in the nav for others, and a direct URL bounces
  const me = await getCurrentUser();
  if (!me?.isAdmin) redirect("/");
  const plans = await getPlanNos();
  return (
    <ReadingColumn width="3xl" className="space-y-5">
      <PageHead title="Plan import" sub="Monthly plans (Transformers · LV panels · meter boxes) and the weekly delivery schedule — read by the AI" />
      <PlanImport />
      {plans.length > 0 && <p className="text-xs text-muted">Weekly plans already in: {plans.join(", ")}</p>}
    </ReadingColumn>
  );
}
