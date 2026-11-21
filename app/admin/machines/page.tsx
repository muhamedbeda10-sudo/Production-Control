import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab } from "@/lib/server/auth";
import { getAllMachines } from "@/lib/server/machines";
import { MachinesManager } from "./MachinesManager";

export const metadata = { title: "Machines — ATC" };
export const dynamic = "force-dynamic";

export default async function MachinesPage() {
  await guardTab("/admin/machines");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  if (!hasPerm(me, "machines.manage")) redirect("/");

  return <MachinesManager machines={await getAllMachines()} />;
}
