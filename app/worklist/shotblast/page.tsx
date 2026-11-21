import { FloorDeptPage } from "@/components/FloorDeptPage";
import { guardTab } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

// Shot blast on the Floor. It is recorded here: the lines Welding finished,
// and nothing else.
export default async function ShotBlastWorklistPage() {
  await guardTab("/worklist/shotblast");
  return <FloorDeptPage dept="ShotBlast" title="Shot Blast" sub="Transformers" />;
}
