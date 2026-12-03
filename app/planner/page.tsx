import { guardTab } from "@/lib/server/auth";
import { PLANNER_PAGE, plannerFrameSrc } from "@/lib/domain/planning";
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
  return (
    <>
      <h1 className="sr-only">Planning</h1>
      <PlannerFrame src={plannerFrameSrc(p)} />
    </>
  );
}
