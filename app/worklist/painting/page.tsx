import { FloorMachinesPage } from "@/components/FloorMachinesPage";
import { LvWorklistPage } from "@/components/LvWorklistPage";
import { guardTab } from "@/lib/server/auth";
import { getActiveLine } from "@/lib/server/line";

export const dynamic = "force-dynamic";

// Painting on the Floor — the panels' page when LV Panels is on screen. It is
// recorded here: the lines Shot Blast finished (the panels': the ones bent),
// and nothing else.
export default async function PaintingWorklistPage() {
  const line = await getActiveLine();
  await guardTab("/worklist/painting", line);
  if (line === "LV") return <LvWorklistPage stage="Painting" />;
  return <FloorMachinesPage dept="Painting" title="Painting" sub="Transformers" />;
}
