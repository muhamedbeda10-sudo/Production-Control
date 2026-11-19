import { FloorMachinesPage } from "@/components/FloorMachinesPage";
import { guardTab } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

// Fabrication on the Floor: the machines and the sheet jobs on them, and
// under them the lines the weekly plan asks of it by today — a promise is
// due some days before its delivery day (Settings: 4), the backlog with it.
// The cut pieces are recorded here or on the Plan Tracker, the same column
// behind the same key; what Fabrication finishes goes down to Welding's
// page. A panel is punched and bent, not cut: this page is the transformers'
// alone (PINNED_LINE).
export default async function CutWorklistPage() {
  await guardTab("/worklist/cut");
  return <FloorMachinesPage dept="Cut" title="Fabrication" sub="Transformers" />;
}
