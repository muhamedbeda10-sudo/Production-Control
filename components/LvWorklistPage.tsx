import { FloorDeptPage } from "@/components/FloorDeptPage";
import type { LvStage } from "@/lib/domain/lv";
import type { FloorDept } from "@/components/FloorDeptPage";

// The LV panels' page for one stage on the Floor. Punching is recorded on
// the LV Plan Tracker: its page has no lines, only the Floor's reminders. Bending and painting are recorded here, on the lines
// the stage before handed over — their pages are those lines alone; bending
// is typed on the LV Plan Tracker too, the one total.

const BAY: Record<LvStage, FloorDept> = { Punching: "Cut", Bending: "Cut", Painting: "Painting" };

export async function LvWorklistPage({ stage }: { stage: LvStage }) {
  return <FloorDeptPage dept={BAY[stage]} title={`${stage} — LV Panels`} sub="LV Panels" lvStage={stage} />;
}
