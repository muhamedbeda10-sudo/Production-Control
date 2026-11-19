import { FloorMachinesPage } from "@/components/FloorMachinesPage";
import { guardTab } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

// Welding on the Floor — the transformers' alone (PINNED_LINE; a panel is not
// welded). Welding is recorded here: the lines Fabrication finished, and
// nothing else.
export default async function WeldingWorklistPage() {
  await guardTab("/worklist/welding");
  return <FloorMachinesPage dept="Welding" title="Welding" sub="Transformers" />;
}
