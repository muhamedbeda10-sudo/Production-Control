import { FloorDeptPage } from "@/components/FloorDeptPage";
import { guardTab } from "@/lib/server/auth";

export const dynamic = "force-dynamic";

// Delivered on the Floor — the transformers' alone (PINNED_LINE). What each
// component finished (its painting, the core's shot blast) and has not been
// handed on: recorded here, behind the Delivered key — the Plan Tracker only reads.
export default async function DeliveredWorklistPage() {
  await guardTab("/worklist/delivered");
  return <FloorDeptPage dept="Delivered" title="Delivered" sub="Transformers" />;
}
