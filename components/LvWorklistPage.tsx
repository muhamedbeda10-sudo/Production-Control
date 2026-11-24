import { FloorDeptPage } from "@/components/FloorDeptPage";
import type { LvStage } from "@/lib/domain/lv";
import type { FloorDept } from "@/components/FloorDeptPage";

// The LV panels' page for one stage on the Floor: every stage is recorded
// here, on its page alone — Punching on what the plan asks (a pressed part's
// press beside its punch), Bending and Painting on the lines the stage before
// handed over. The LV Plan Tracker only reads.

const BAY: Record<LvStage, FloorDept> = { Punching: "Cut", Bending: "Cut", Painting: "Painting" };

export async function LvWorklistPage({ stage }: { stage: LvStage }) {
  return <FloorDeptPage dept={BAY[stage]} title={`${stage} — LV Panels`} sub="LV Panels" lvStage={stage} />;
}
