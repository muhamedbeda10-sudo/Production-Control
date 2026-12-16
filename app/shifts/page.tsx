import { redirect } from "next/navigation";
import { getCurrentUser, hasPerm, guardTab } from "@/lib/server/auth";
import { shiftPermKey } from "@/lib/domain/permissions";
import { ROSTER_DEPTS } from "@/lib/domain/shifts";
import { pastDayOr } from "@/lib/domain/dates";
import { getShiftHistory } from "@/lib/server/shifts";
import { getShiftHours } from "@/lib/server/data";
import { getDowntimeDay } from "@/lib/server/downtime";
import { ShiftDowntime } from "@/components/ShiftDowntime";
import { PageHead } from "@/components/ui";
import { Segmented } from "@/components/primitives";
import { RememberLastVisit } from "@/components/RememberLastVisit";
import { ShiftsWorkspace, type WorkspaceTab } from "@/components/ShiftsWorkspace";
import { UrlDateSlicer } from "@/components/UrlDateSlicer";
import { ShiftsLineFilter } from "@/components/ShiftsLineFilter";
import { addDaysISO, DAY_PRESETS, slicerMin } from "@/lib/domain/dateSlicer";
import { parseRosterFilter, rosterDepts } from "@/lib/domain/roster";
import { ROSTER_DEPT_LINE } from "@/lib/domain/shifts";
import { attOfDay, attRowsOfDay, attSourceKey, attSourcesOf, engineShifts, logTabCounts, papersOfDay, recordingPapersOf } from "@/lib/server/tracking";
import { LogTabs } from "@/components/LogTabs";
import { LogSearch, LogShowVoided } from "@/components/LogSearch";
import { papersOfDayOf } from "@/lib/tracking/papersNudge";
import { AttendanceLog } from "@/components/AttendanceLog";
import { userCan } from "@/lib/server/access";
import { PaperPanel } from "@/components/PaperPanel";
import type { DeptSources } from "@/lib/domain/attSources";
import { canTypeAtt } from "@/lib/server/attTyping";
import { AttendanceTyping } from "@/components/AttendanceTyping";
import { NoProductionTicks } from "@/components/NoProductionTicks";
import { noProductionOf } from "@/lib/server/zeroPapers";
import Link from "next/link";
import { ATT_ROSTER } from "@/lib/tracking/oldTracker";
import { SHIFT_START, dayBefore, factoryNow, shiftDay, shiftStarted, type FactoryNow, type ShiftName } from "@/lib/tracking/intake";

export const metadata = { title: "Shifts — ATC" };
export const dynamic = "force-dynamic";

// The supervisors' page: one day, its attendance by department — total
// man-power, present, absent, overtime, as the daily report keeps it — and its
// machine stops, filtered by line or section on top. Viewing is free;
// recording a department needs its shifts.<dept> permission (shifts.lv for
// the panels). The same figures come from the daily report uploaded on the
// Plan Tracker.
export default async function ShiftsPage({ searchParams }: { searchParams: Promise<{ day?: string; sec?: string; view?: string; rec?: string; paper?: string }> }) {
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
  // attendance is the tracking engine's count (Beda 09-12): from Record papers or typed here (18:01, both). When the
  // engine cannot give the day the page says so: no fallback form (the old one saved into a table nothing reads).
  const [shiftHours, history, downtime, att, typed, attSrc, attRows, tabs, chips] = await Promise.all([
    getShiftHours(), getShiftHistory(depts), getDowntimeDay(day), engineAttendanceOf(day),
    attOfDay(day).catch(() => null), // its departments decide the Type buttons; cheap (no engine run)
    attSourcesOf(day), // the papers each department shift's attendance came from (#914)
    attRowsOfDay(day), // Log › Attendance: the rows as recorded, one per paper's row (#977)
    logTabCounts(day, day, day), // the Log's tabs' counts (#1003)
    papersOfDay(day).catch(() => null), // the papers the day still misses (#1003)
  ]);
  const { eng, error: engError } = att;
  const lines = new Set(depts.map((d) => ROSTER_DEPT_LINE[d]));
  const engGroups = (eng?.groups ?? [])
    .filter((g) => lines.has(g.line))
    .map((g) => ({ ...g, rows: g.rows.filter((r) => { const d = ATT_ROSTER[r.dept.toLowerCase()]; return !d || depts.includes(d); }) }))
    .filter((g) => g.rows.length);
  const sources: DeptSources = Object.fromEntries(engGroups.flatMap((g) => g.rows).map((r) => [r.dept, Object.fromEntries((["Day", "Night"] as const).flatMap((sh) => {
    const xs = attSrc.sources[attSourceKey(sh, r.dept)];
    return xs ? [[sh, xs]] : [];
  }))]));
  // only departments the engine's list knows (the save refuses any other) and the user records
  const typable = engGroups.flatMap((g) => g.rows.map((r) => r.dept)).filter((d) => typed?.depts.includes(d) && canTypeAtt(me, d));
  const canType = typable.length > 0;
  // "No production" per department of the shift typed (#269): the departments on screen that hand in a paper
  const shown = new Set(engGroups.flatMap((g) => g.rows.map((r) => r.dept.trim().toLowerCase())));
  const noProd = rec && canType && shiftStarted(day, rec, now)
    ? await noProductionOf(day, rec).then((v) => v?.rows.filter((r) => shown.has(r.dept.toLowerCase())) ?? null).catch(() => null)
    : null;
  const scopedDowntime = { ...downtime, rows: downtime.rows.filter((r) => depts.some((d) => d === r.dept)), machines: downtime.machines.filter((m) => depts.some((d) => d === m.dept)) };
  const editableDepts = ROSTER_DEPTS.filter((d) => hasPerm(me, shiftPermKey(d)));
  // the days that hold attendance (the day picker's marks): typed (history) and from the papers (the engine)
  const recordedByDay = new Set([...history.map((h) => h.dateISO), ...(eng?.days.keys() ?? [])]);
  // the Log is rows only (Beda 16-12, #977): the day's attendance rows of the line or section on screen, and what the
  // paper panel opens for them and for the stops
  const inScope = (dept: string) => { const d = ATT_ROSTER[dept.trim().toLowerCase()]; return !d || depts.includes(d); };
  const dayAtt = attRows.filter((a) => inScope(a.dept));
  // the paper open on another tab of the Log stays open here (#1003), every paper of the day can be: its tab adds what
  // the reader missed (Beda 16-12)
  const asked = Number(sp.paper) || null;
  const papers = await recordingPapersOf([...dayAtt.map((a) => a.recording), ...downtime.rows.map((r) => r.recording ?? null), ...Object.keys(tabs.byPaper).map(Number), asked]);

  return (
    <div className="space-y-3">
      <RememberLastVisit storageKey="shifts:last" view={view} />
      {/* the open view's own heading: the stops are not the attendance (LIVE-7) */}
      <PageHead title="Log" sub={view === "downtime" ? "Machine stops of the day — which machine, how long and why" : "The day's attendance rows, each from its paper"} />
      <LogTabs here={view === "downtime" ? "stops" : "att"} day={day} counts={tabs} missing={chips ? papersOfDayOf(day, chips).missing : []} />
      <PaperPanel papers={papers} className="space-y-3">
      <ShiftsWorkspace
        bar={
          <><ShiftsLineFilter
            filter={filter}
            period={
              <UrlDateSlicer
                inline encoding="day" mode="day" from={day} to={day} min={slicerMin([], today, addDaysISO(today, -60), day)} max={today} today={today}
                label="Day" presets={DAY_PRESETS} marks={[...recordedByDay]}
              />
            }
          /><LogSearch />{view === "attendance" && <LogShowVoided />}</>
        }
        tools={view === "attendance" && canType ? <AttendanceModes day={day} sec={sp.sec} rec={rec} now={now} /> : undefined}
        view={view}
        attendance={
          /* the forms are keyed on the day (and shift) so a draft starts fresh on every navigation; a paper opens beside them (#914) */
          <div className="space-y-4">
            {engError
              ? <p className="alert alert-bad" role="alert">{engError}</p>
              : engGroups.length === 0
                ? <p className="card p-4 text-center text-sm text-muted" role="status">No department of this line or section is in the attendance list.</p>
                : rec && typed && canType && !shiftStarted(day, rec, now)
                  ? <p role="status" className="rounded-lg border border-warn-fg/30 bg-warn-bg px-3 py-2 text-center text-sm font-semibold text-warn-fg">
                      The {rec} shift of {day} starts at {SHIFT_START[rec]}: it has not begun, so it cannot be typed yet.{" "}
                      <Link className="underline" href={`/shifts?${new URLSearchParams({ day: dayBefore(day), ...(sp.sec ? { sec: sp.sec } : {}), rec: rec.toLowerCase() })}`} scroll={false}>Type the {rec.toLowerCase()} of {dayBefore(day)}</Link>
                    </p>
                : rec && typed && canType
                  ? <AttendanceTyping key={`${day}|${rec}`} at={typed.at} groups={engGroups} dayISO={day} shift={rec} hrs={shiftHours} editable={rec ? typable.filter((d) => !(attSrc.sources[attSourceKey(rec, d)] ?? []).some((x) => x.recording !== null)) : typable}
                      prefill={Object.fromEntries(engGroups.flatMap((g) => g.rows).flatMap((r) => { const f = typed.rows[`${rec.toLowerCase()}|${r.dept.trim().toLowerCase()}`]; return f ? [[r.dept, f]] : []; }))} sources={sources} />
                  : <AttendanceLog search rows={dayAtt} hrs={shiftHours} canFix={userCan(me, "papers.fix")} empty="No attendance recorded on this day."
                      addTo={userCan(me, "papers.record") ? { day, depts: engGroups.flatMap((g) => g.rows.map((r) => r.dept)) } : undefined} />}
            {!engError && rec && noProd && <NoProductionTicks key={`${day}|${rec}`} dayISO={day} shift={rec} rows={noProd} editable={noProd.filter((r) => canTypeAtt(me, r.dept)).map((r) => r.dept)} />}
          </div>
        }
        downtime={<ShiftDowntime key={`${day}:${filter}`} data={scopedDowntime} editableDepts={editableDepts.filter((d) => depts.includes(d))} />}
      />
      </PaperPanel>
    </div>
  );
}

/** The engine's attendance of the day, or the reason it cannot be shown (said on the page, logged when it fails). */
async function engineAttendanceOf(day: string): Promise<{ eng: Awaited<ReturnType<typeof engineShifts>>; error: string | null }> {
  try {
    const eng = await engineShifts(day);
    return eng
      ? { eng, error: null }
      : { eng, error: "The tracking data is not loaded yet, so the day's attendance cannot be counted. Reload the page in a minute; if it stays, tell the admin." };
  } catch (e) {
    console.error("[shifts] the engine's attendance failed", e);
    return { eng: null, error: "The day's attendance could not be counted: the tracking engine failed. Reload the page; if it stays, tell the admin." };
  }
}

/** View the day (both shifts, as the report counts them) or type one shift's attendance. A shift of today that has not
 *  begun yet (tonight's night before 19:00) is never typed: its button types the one before it, the day before (LOG-4). */
function AttendanceModes({ day, sec, rec, now }: { day: string; sec?: string; rec: "Day" | "Night" | null; now: FactoryNow }) {
  const href = (d: string, r?: string) => `/shifts?${new URLSearchParams({ day: d, ...(sec ? { sec } : {}), ...(r ? { rec: r } : {}) })}`;
  const typeOption = (s: ShiftName) => {
    const d = shiftDay(day, s, now);
    return { value: d === day ? s : `last-${s}`, label: d === day ? `Type ${s} shift` : `Type last ${s.toLowerCase()} (${d.slice(8, 10)}-${d.slice(5, 7)})`, href: href(d, s.toLowerCase()) };
  };
  // a shift typed for the day before is never the lit one
  const options = [{ value: "both", label: "Day + Night", href: href(day) }, typeOption("Day"), typeOption("Night")];
  return (
    <span className="no-print" title="Typed here or recorded from the papers through the API: one count either way">
      <Segmented label="Attendance" value={rec ?? "both"} scroll={false} options={options} />
    </span>
  );
}
