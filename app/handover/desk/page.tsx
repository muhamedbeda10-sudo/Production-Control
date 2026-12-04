import { redirect } from "next/navigation";
import { getCurrentUser, guardTab } from "@/lib/server/auth";
import { factoryDayISO, pastDayOr } from "@/lib/domain/dates";
import { ROSTER_DEPTS } from "@/lib/domain/shifts";
import { getDeskDay } from "@/lib/server/productionDesk";
import { getDeptAttendanceDay } from "@/lib/server/deptAttendance";
import { ProductionDesk } from "@/components/ProductionDesk";
import { DeptAttendance } from "@/components/DeptAttendance";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Record production — ATC" };
export const dynamic = "force-dynamic";

// The production desk: the owner records the whole plant's day here, machine
// by machine, shift by shift — and the day's attendance by department below
// (the Shifts page's, the same figures).
export default async function DeskPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  await guardTab("/handover");
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const today = factoryDayISO(new Date());
  const day = pastDayOr((await searchParams).day, today);
  if (!me.isAdmin) {
    return (
      <>
        <PageHead title="Record production" sub="Machine by machine, shift by shift" />
        <p className="text-sm text-muted">Only an admin records here.</p>
      </>
    );
  }
  const [data, attendance] = await Promise.all([getDeskDay(day), getDeptAttendanceDay(day)]);
  return (
    <div className="space-y-6">
      <PageHead title="Record production" sub="Machine by machine, shift by shift — the app puts it on the open orders" />
      <ProductionDesk key={day} data={data} todayISO={today} />
      <section className="space-y-2">
        <h2 className="text-base font-bold">Attendance · {day}</h2>
        <DeptAttendance key={day} data={attendance} editableDepts={[...ROSTER_DEPTS]} depts={[...ROSTER_DEPTS]} />
      </section>
    </div>
  );
}
