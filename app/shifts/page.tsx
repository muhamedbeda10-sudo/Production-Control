import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab } from "@/lib/server/auth";
import { shiftPermKey } from "@/lib/domain/permissions";
import { ROSTER_DEPTS } from "@/lib/domain/shifts";
import { pastDayOr } from "@/lib/domain/dates";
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
import { ROSTER_DEPT_LINE } from "@/lib/domain/shifts";
import { attOfDay, engineShifts } from "@/lib/server/tracking";
import { canTypeAtt } from "@/lib/server/attTyping";
import { AttendanceTyping } from "@/components/AttendanceTyping";
import Link from "next/link";
import { ATT_ROSTER } from "@/lib/tracking/oldTracker";
import { SHIFT_START, dayBefore, factoryNow, shiftDay, shiftStarted, type FactoryNow, type ShiftName } from "@/lib/tracking/intake";
import { EngineAttendance } from "@/components/EngineAttendance";
import { RecordedHistoryButton } from "@/components/RecordedHistoryButton";

export const metadata = { title: "Shifts — ATC" };
export const dynamic = "force-dynamic";

// The supervisors' page: one day, its attendance by department — total
// man-power, present, absent, overtime, as the daily report keeps it — and its
// machine stops, filtered by line or section on top. Viewing is free;
// recording a department needs its shifts.<dept> permission (shifts.lv for
// the panels). The same figures come from the daily report uploaded on the
// Plan Tracker.
export default async function ShiftsPage({ searchParams }: { searchParams: Promise<{ day?: string; sec?: string; view?: string; rec?: string }> }) {
  await guardTab("/shifts");
  const me = await getCurrentUser();
  if (!me) redirect("/login");

  const sp = await searchParams;
  const now = factoryNow(new Date()), today = now.today;
  const day = pastDayOr(sp.day, today);
  const view: WorkspaceTab = sp.view === "downtime" ? "downtime" : "attendance";
  const filter = parseRosterFilter(sp.sec);

  const depts = rosterDepts(filter);
  const rec = sp.rec === "day" ? "Day" : sp.rec === "night" ? "Night" : null; // typing one shift's attendance
  const [data, history, downtime, eng, typed] = await Promise.all([
    getDeptAttendanceDay(day), getShiftHistory(depts), getDowntimeDay(day), engineShifts(day).catch(() => null),
    attOfDay(day).catch(() => null), // its departments decide the Type buttons; cheap (no engine run)
  ]);
  // attendance is the tracking engine's count (Beda 09-12): from Read papers or typed here (18:01, both), in the old
  // table; the old roster form only while the engine has no inputs
  const lines = new Set(depts.map((d) => ROSTER_DEPT_LINE[d]));
  const engGroups = (eng?.groups ?? [])
    .filter((g) => lines.has(g.line))
    .map((g) => ({ ...g, rows: g.rows.filter((r) => { const d = ATT_ROSTER[r.dept.toLowerCase()]; return !d || depts.includes(d); }) }))
    .filter((g) => g.rows.length);
  // only departments the engine's list knows (the save refuses any other) and the user records
  const typable = engGroups.flatMap((g) => g.rows.map((r) => r.dept)).filter((d) => typed?.depts.includes(d) && canTypeAtt(me, d));
  const canType = typable.length > 0;
  const scopedDowntime = { ...downtime, rows: downtime.rows.filter((r) => depts.some((d) => d === r.dept)), machines: downtime.machines.filter((m) => depts.some((d) => d === m.dept)) };
  const editableDepts = ROSTER_DEPTS.filter((d) => hasPerm(me, shiftPermKey(d)));
  // the last 30 days at a glance: the departments with people in the line or
  // section on screen, against the ones that recorded each day
  const staffedDepts = depts.filter((d) => data.rows.some((r) => r.dept === d && (r.listed > 0 || r.source)));
  // the days each department recorded: typed (history) and from the papers (the engine)
  const recordedByDay = new Map(history.map((h) => [h.dateISO, new Set(h.depts)]));
  for (const [iso, ds] of eng?.days ?? []) recordedByDay.set(iso, new Set([...(recordedByDay.get(iso) ?? []), ...ds]));
  const coverage = shiftCoverage({ todayISO: today, days: 30, expected: staffedDepts, recordedByDay });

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
                presets={["today", "yesterday"]} marks={[...recordedByDay.keys()]}
              />
            }
          />
        }
        initialView={view}
        editableDepts={editableDepts}
        today={today}
        attendance={
          /* the forms are keyed on the day (and shift) so a draft starts fresh on every navigation */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {canType ? <AttendanceModes day={day} sec={sp.sec} rec={rec} now={now} /> : <span />}
              <RecordedHistoryButton query={`att=${day}`} title={`Attendance recorded for ${day}`} label="Who recorded it" logHref={`/log?day=${day}&kind=att`} />
            </div>
            {engGroups.length === 0
              ? <DeptAttendance key={day} data={data} editableDepts={editableDepts.filter((d) => depts.includes(d))} depts={depts} />
              : rec && typed && canType && !shiftStarted(day, rec, now)
                ? <p role="status" className="rounded-lg border border-warn-fg/30 bg-warn-bg px-3 py-2 text-center text-sm font-semibold text-warn-fg">
                    The {rec} shift of {day} starts at {SHIFT_START[rec]}: it has not begun, so it cannot be typed yet.{" "}
                    <Link className="underline" href={`/shifts?${new URLSearchParams({ day: dayBefore(day), ...(sp.sec ? { sec: sp.sec } : {}), rec: rec.toLowerCase() })}`} scroll={false}>Type the {rec.toLowerCase()} of {dayBefore(day)}</Link>
                  </p>
              : rec && typed && canType
                ? <AttendanceTyping key={`${day}|${rec}`} at={typed.at} groups={engGroups} dayISO={day} shift={rec} hrs={data.shiftHours} editable={typable}
                    prefill={Object.fromEntries(engGroups.flatMap((g) => g.rows).flatMap((r) => { const f = typed.rows[`${rec.toLowerCase()}|${r.dept.trim().toLowerCase()}`]; return f ? [[r.dept, f]] : []; }))} />
                : <EngineAttendance groups={engGroups} hrs={data.shiftHours} />}
          </div>
        }
        downtime={<ShiftDowntime key={`${day}:${filter}`} data={scopedDowntime} editableDepts={editableDepts.filter((d) => depts.includes(d))} />}
        history={history}
        dayISO={day}
        filter={filter}
      />
    </div>
  );
}

/** View the day (both shifts, as the report counts them) or type one shift's attendance. A shift of today that has not
 *  begun yet (tonight's night before 19:00) is never typed: its button types the one before it, the day before (LOG-4). */
function AttendanceModes({ day, sec, rec, now }: { day: string; sec?: string; rec: "Day" | "Night" | null; now: FactoryNow }) {
  const href = (d: string, r?: string) => `/shifts?${new URLSearchParams({ day: d, ...(sec ? { sec } : {}), ...(r ? { rec: r } : {}) })}`;
  const tab = (label: string, d: string, r: string | undefined, on: boolean) => (
    <Link href={href(d, r)} className={`chip-toggle ${on ? "is-on" : ""}`} aria-pressed={on} scroll={false}>{label}</Link>
  );
  const typeTab = (s: ShiftName) => {
    const d = shiftDay(day, s, now);
    return tab(d === day ? `Type ${s} shift` : `Type last ${s.toLowerCase()} (${d.slice(8, 10)}-${d.slice(5, 7)})`, d, s.toLowerCase(), rec === s && d === day);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 no-print">
      {tab("Day + Night", day, undefined, !rec)}
      {typeTab("Day")}
      {typeTab("Night")}
      <span className="text-xs text-muted">Typed here or read with Read papers on the Plan Tracker — one count either way.</span>
    </div>
  );
}
