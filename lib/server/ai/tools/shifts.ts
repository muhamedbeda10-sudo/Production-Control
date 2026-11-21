import "server-only";
import { getShiftRoster } from "@/lib/server/shifts";
import { ATTENDANCE_TIME, ROSTER_DEPTS, SHIFT_CODES, attendanceOf, shiftSplit, type RosterDept } from "@/lib/domain/shifts";
import { WORKER_DEPT_LABEL } from "@/lib/domain/workerSections";
import { type ReadTool } from "./types";

// The SHIFT ROSTER for the assistant: who worked each day in each department,
// on which shift and with how much overtime — what the Shifts tab records,
// and the calibration and the capacity check sum. Through the tab's own
// actions, under the person's own shift-log permission for each department.
//
// A department's day is saved WHOLE, as the tab saves it: every worker of the
// department gets a row, so the day's man-hours stay a plain sum. A worker
// the day has no record for yet is "not set" on the tab, and the tab will not
// save while anyone is — so neither does the assistant: it names them, or
// says what `rest` they get (day, night, absent, or "usual" — each on the
// shift the workers list says he usually works; vacation is absent), or
// the change is refused. Undone by putting the day back exactly as it was,
// its man-hours figure included.

const TABS = ["shifts"] as const;
const DAY = { type: "string", format: "date" } as const;
const DEPT = { type: "string", enum: [...ROSTER_DEPTS], description: "Cut = Fabrication. LV panels: Punching, Bending, PaintingLV." } as const;
export const SHIFT = { type: "string", enum: [...SHIFT_CODES], description: `S9 = day shift ${ATTENDANCE_TIME.day}, S11 = night shift ${ATTENDANCE_TIME.night}. Both include a one-hour break.` } as const;

const label = (d: RosterDept) => WORKER_DEPT_LABEL[d];

// ------------------------------------------------------------------ read

interface DayInput {
  date: string;
  depts?: RosterDept[];
}

export const getShiftDayTool: ReadTool<DayInput> = {
  kind: "read",
  name: "get_shift_day",
  title: "Reading the shift roster",
  description:
    `One day of the shift roster, as the Shifts tab shows it: per department, who came on the day shift (S9, ${ATTENDANCE_TIME.day}) and who on the night shift (S11, ${ATTENDANCE_TIME.night}), who was absent and who is not set yet, with each worker on its list (badge, name, sections, attendance day / night / absent / unset, overtime, note, and usualShift — the shift the workers list says he usually works, S9 or S11, which is NOT a record of the day), whether the department's day was saved, and its man-hours. A worker whose attendance is "unset" is NOT SET: the day has no record for him yet, and the department's day cannot be saved until he is set. Read it before you prepare record_shift_day.`,
  schema: {
    type: "object",
    properties: { date: DAY, depts: { type: "array", minItems: 1, maxItems: ROSTER_DEPTS.length, items: DEPT, description: "The departments to read — all of them when left out." } },
    required: ["date"],
    additionalProperties: false,
  },
  tabs: TABS,
  status: (i) => `Reading the shift roster of ${i.date}`,
  async run(i) {
    const r = await getShiftRoster(i.date);
    const depts = i.depts ?? ROSTER_DEPTS.filter((d) => r.lines.some((l) => l.dept === d));
    return {
      ok: true,
      text: JSON.stringify({
        date: r.dateISO,
        shiftHours: { S9: r.shiftHours.short, S11: r.shiftHours.long, usualOvertime: r.shiftHours.overtime, nightOvertime: r.shiftHours.nightOvertime ?? 3 },
        departments: depts.map((d) => {
          const lines = r.lines.filter((l) => l.dept === d);
          const s = shiftSplit(lines, r.shiftHours);
          return {
            dept: d,
            name: label(d),
            saved: r.savedDepts.includes(d),
            workers: s.workers,
            dayShift: s.day.people,
            nightShift: s.night.people,
            absent: s.absent,
            notSet: s.unset,
            manHours: s.hours,
            overtimeH: s.day.overtimeH + s.night.overtimeH,
            dayOvertimeH: s.day.overtimeH, nightOvertimeH: s.night.overtimeH,
            capacityMhPerDay: r.capacityMh[d] ?? null,
            columns: ["badge", "name", "sections", "attendance", "overtimeH", "center", "note", "onVacation", "usualShift"],
            rows: lines.map((l) => [l.empId, l.name, l.sectionLabels.join(", "), attendanceOf(l), l.overtimeH, l.center, l.note || null, l.onVacation, l.usualShift]),
          };
        }),
        recordedBy: r.recordedBy,
      }),
    };
  },
};

export const SHIFT_TOOLS = [getShiftDayTool] as const;
