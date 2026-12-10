import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab, denyScreen } from "@/lib/server/auth";
import { getPlant } from "@/lib/server/plant";
import { PlantManager } from "./PlantManager";

export const metadata = { title: "Plant setup — ATC" };
export const dynamic = "force-dynamic";

// Admin → Plant setup: the places of the plant, their work centres and the
// machines in them, and who works each machine as a rule. Behind its own key
// (plant.manage), like Production Workers: whoever does not keep the plant
// is sent home.
export default async function PlantPage() {
  await guardTab("/admin/plant");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!hasPerm(me, "plant.manage")) denyScreen("/admin/plant");
  return <PlantManager data={await getPlant()} />;
}
