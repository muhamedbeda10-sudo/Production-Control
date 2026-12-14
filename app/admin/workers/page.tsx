import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab, denyScreen } from "@/lib/server/auth";
import { getAllWorkers } from "@/lib/server/workers";
import { getWorkerMachines } from "@/lib/server/plant";
import { WorkersManager } from "./WorkersManager";
import { ShiftHoursForm } from "@/components/ShiftHoursForm";
import { getShiftHours } from "@/lib/server/data";

export const metadata = { title: "Workers — ATC" };
export const dynamic = "force-dynamic";

export default async function WorkersPage() {
  await guardTab("/admin/workers");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!hasPerm(me, "workers.manage")) denyScreen("/admin/workers");

  const [workers, hours, onMachines] = await Promise.all([getAllWorkers(), getShiftHours(), getWorkerMachines()]);

  // what a shift is worth sits with the people who work it — set by an admin
  return (
    <WorkersManager
      workers={workers}
      machinesOf={Object.fromEntries(onMachines)}
      shiftHours={me.isAdmin ? <ShiftHoursForm short={hours.short} long={hours.long} overtime={hours.overtime} nightOvertime={hours.nightOvertime} offDays={hours.offDays} /> : undefined}
    />
  );
}
