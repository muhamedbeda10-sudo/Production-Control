import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab } from "@/lib/server/auth";
import { shiftPermKey } from "@/lib/domain/permissions";
import { ROSTER_DEPTS } from "@/lib/domain/shifts";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";
import { getShiftHistory } from "@/lib/server/shifts";
import { getDeptAttendanceDay } from "@/lib/server/deptAttendance";
import { getDowntimeDay } from "@/lib/server/downtime";
import { ShiftDowntime } from "@/components/ShiftDowntime";
import { PageHead } from "@/components/ui";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { DeptAttendance } from "@/components/DeptAttendance";
import { ShiftsWorkspace, type WorkspaceTab } from "@/components/ShiftsWorkspace";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { ShiftsLineFilter } from "@/components/ShiftsLineFilter";
import { ShiftDaysStrip } from "@/components/ShiftDaysStrip";
import { shiftCoverage } from "@/lib/domain/shiftCoverage";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { parseRosterFilter, rosterDepts } from "@/lib/domain/roster";

export const metadata = { title: "Shifts — ATC" };
export const dynamic = "force-dynamic";

// The supervisors' page: one day, its attendance by department — total
// man-power, present, absent, overtime, as the daily report keeps it — and its
// machine stops, filtered by line or section on top. Viewing is free;
// recording a department needs its shifts.<dept> permission (shifts.lv for
// the panels). The same figures come from the daily report uploaded on the
// Plan Tracker.
export default async function ShiftsPage({ searchParams }: { searchParams: Promise<{ day?: string; sec?: string; view?: string }> }) {
  await guardTab("/shifts");
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const sp = await searchParams;
  const today = factoryDayISO(new Date());
  const requestedDay = sp.day?.trim() ?? today;
  const day = parseISODate(requestedDay) && requestedDay <= today ? requestedDay : today;
  const view: WorkspaceTab = sp.view === "downtime" ? "downtime" : "attendance";
  const filter = parseRosterFilter(sp.sec);

  const depts = rosterDepts(filter);
  const [data, history, downtime] = await Promise.all([getDeptAttendanceDay(day), getShiftHistory(depts), getDowntimeDay(day)]);
  const scopedDowntime = { ...downtime, rows: downtime.rows.filter((r) => depts.some((d) => d === r.dept)), machines: downtime.machines.filter((m) => depts.some((d) => d === m.dept)) };
  const editableDepts = ROSTER_DEPTS.filter((d) => hasPerm(me, shiftPermKey(d)));
  // the last 30 days at a glance: the departments with people in the line or
  // section on screen, against the ones that recorded each day
  const staffedDepts = depts.filter((d) => data.rows.some((r) => r.dept === d && (r.listed > 0 || r.source)));
  const coverage = shiftCoverage({
    todayISO: today, days: 30, expected: staffedDepts,
    recordedByDay: new Map(history.map((h) => [h.dateISO, new Set(h.depts ?? [])])),
  });

  return (
    <div className="space-y-3">
      <RememberLastVisit storageKey="shifts:last" />
      <PageHead title="Shifts" sub="Attendance by department — man-power, present, absent, overtime" />
      <ShiftsWorkspace
        top={<ShiftDaysStrip days={coverage} dayISO={day} />}
        bar={
          <ShiftsLineFilter
            filter={filter}
            period={
              <UrlDateSlicer
                inline encoding="day" mode="day" from={day} to={day} min={[addDaysISO(today, -60), day].sort()[0]} max={today} today={today}
                presets={["today", "yesterday"]} marks={history.map((h) => h.dateISO)}
              />
            }
          />
        }
        initialView={view}
        editableDepts={editableDepts}
        today={today}
        attendance={
          /* keyed on the day so the draft starts fresh on every navigation */
          <DeptAttendance key={day} data={data} editableDepts={editableDepts} depts={depts} />
        }
        downtime={<ShiftDowntime key={`${day}:${filter}`} data={scopedDowntime} editableDepts={editableDepts.filter((d) => depts.includes(d))} />}
        history={history}
        dayISO={day}
        filter={filter}
      />
    </div>
  );
}
