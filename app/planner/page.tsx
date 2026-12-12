import { Suspense } from "react";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { timed } from "@/lib/server/timing";
import { plannerContractNow } from "@/lib/server/plannerApi";
import { redirect } from "next/navigation";
import { PLANNER_PAGE, plannerFrameSrc, retiredPlannerPage } from "@/lib/domain/planning";
import { PlannerFrame } from "./PlannerFrame";

export const metadata = { title: "Planning — ATC" };
export const dynamic = "force-dynamic";

// Planning (the cutting-plan app beside this one, lib/domain/planning.ts) in
// a frame under this app's own menu: the planner hides its own bar and menu
// inside a frame, so there is one navigation. ?p= opens one of its pages
// (where a page of the planner loaded on its own is sent). The frame's
// requests go through /planning/ — this app's sign-in and the Planning key.
export default async function PlannerPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  await guardTab(PLANNER_PAGE);
  const { p } = await searchParams;
  const moved = retiredPlannerPage(p);
  if (moved) redirect(moved);
  const me = await getCurrentUser();
  return (
    <>
      <h1 className="sr-only">Planning</h1>
      {/* the planner's ping may take up to 2 s: the frame does not wait for it (#291) */}
      {(me?.isAdmin || me?.isOwner) && <Suspense fallback={null}><ContractAlert /></Suspense>}
      <PlannerFrame src={plannerFrameSrc(p)} />
    </>
  );
}

/** The planner deployed out of step with this app (audit DEBT-23): said to the admins, who can redeploy. */
async function ContractAlert() {
  const contract = await timed("planner-ping", plannerContractNow);
  return contract.state === "mismatch" ? <p className="alert alert-bad mb-2" role="alert">{contract.message}</p> : null;
}
