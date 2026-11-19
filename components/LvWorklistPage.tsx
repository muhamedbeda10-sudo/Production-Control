import { FloorMachinesPage } from "@/components/FloorMachinesPage";
import type { LvStage } from "@/lib/domain/lv";
import type { BoardDept } from "@/lib/server/machineBoard";

// The LV panels' page for one stage on the Floor. Punching is recorded on
// the LV Plan Tracker: its page is the fabrication bay's machines (its punches
// punch the panels). Bending and painting are recorded here, on the lines
// the stage before handed over — their pages are those lines alone; bending
// is typed on the LV Plan Tracker too, the one total.

const BAY: Record<LvStage, BoardDept> = { Punching: "Cut", Bending: "Cut", Painting: "Painting" };

export async function LvWorklistPage({ stage }: { stage: LvStage }) {
  return <FloorMachinesPage dept={BAY[stage]} title={`${stage} — LV Panels`} sub="LV Panels" lvStage={stage} />;
}
