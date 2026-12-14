import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab, denyScreen } from "@/lib/server/auth";
import { getPlant } from "@/lib/server/plant";
import { PlantManager } from "./PlantManager";
import { ShiftHoursForm } from "@/components/ShiftHoursForm";
import { getShiftHours } from "@/lib/server/data";

export const metadata = { title: "Plant setup — ATC" };
export const dynamic = "force-dynamic";

// Admin → Plant setup: the places of the plant, their work centres and the
// machines in them, and (an admin's) what the shifts are worth. Behind its own
// key (plant.manage): whoever does not keep the plant is sent home.
export default async function PlantPage() {
  await guardTab("/admin/plant");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!hasPerm(me, "plant.manage")) denyScreen("/admin/plant");
  const [data, hours] = await Promise.all([getPlant(), getShiftHours()]);
  return <PlantManager data={data} shiftHours={me.isAdmin ? <ShiftHoursForm short={hours.short} long={hours.long} overtime={hours.overtime} nightOvertime={hours.nightOvertime} offDays={hours.offDays} /> : undefined} />;
}
