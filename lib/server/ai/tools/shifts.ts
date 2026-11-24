import "server-only";
import { getDeptAttendanceDay } from "@/lib/server/deptAttendance";
import { ROSTER_DEPTS, type RosterDept } from "@/lib/domain/shifts";
import { WORKER_DEPT_LABEL } from "@/lib/domain/workerSections";
import { type ReadTool } from "./types";

// The day's ATTENDANCE for the assistant, read-only: each department's
// man-power, present, absent and overtime — what the Shifts tab records, or
// the daily report uploaded on the Plan Tracker.

const TABS = ["shifts"] as const;
const DAY = { type: "string", format: "date" } as const;
const DEPT = { type: "string", enum: [...ROSTER_DEPTS], description: "Cut = Fabrication. LV panels: Punching, Bending, PaintingLV." } as const;

const label = (d: RosterDept) => WORKER_DEPT_LABEL[d];

// ------------------------------------------------------------------ read

interface DayInput {
  date: string;
  depts?: RosterDept[];
}

export const getShiftDayTool: ReadTool<DayInput> = {
  kind: "read",
  name: "get_shift_day",
  title: "Reading the day's attendance",
  description:
    "One day's attendance by department, as the Shifts tab shows it and the plant's daily report keeps it: per department its total man-power (roster), present, absent, the people on overtime, and the man-hours they make (present × the day shift + overtime people × the overtime period, Settings), with how the day was recorded — manual (typed on Shifts), sheet (uploaded with the daily report on the Plan Tracker), roster (an older day recorded worker by worker) or null (not recorded yet) — and by whom. listed is the active workers registered in the department. Read-only: the day is recorded on the Shifts tab or with the daily report.",
  schema: {
    type: "object",
    properties: { date: DAY, depts: { type: "array", minItems: 1, maxItems: ROSTER_DEPTS.length, items: DEPT, description: "The departments to read — all of them when left out." } },
    required: ["date"],
    additionalProperties: false,
  },
  tabs: TABS,
  status: (i) => `Reading the attendance of ${i.date}`,
  async run(i) {
    const r = await getDeptAttendanceDay(i.date);
    const rows = r.rows.filter((x) => !i.depts || i.depts.includes(x.dept));
    return {
      ok: true,
      text: JSON.stringify({
        date: r.dateISO,
        shiftHours: { dayShift: r.shiftHours.short, overtimePerPerson: r.shiftHours.overtime },
        departments: rows.map((x) => ({ dept: x.dept, name: label(x.dept), line: x.line, recorded: x.source, roster: x.roster, present: x.present, absent: x.absent, overtimePeople: x.overtime, manHours: x.hours, listed: x.listed, recordedBy: x.recordedBy })),
      }),
    };
  },
};

export const SHIFT_TOOLS = [getShiftDayTool] as const;
