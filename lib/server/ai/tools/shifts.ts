import "server-only";
import { engineShifts } from "@/lib/server/tracking";
import { getShiftHours } from "@/lib/server/data";
import { attendanceHours } from "@/lib/domain/attendanceFigures";
import { PRODUCT_LINES, attendanceLineOf, type ProductLine } from "@/lib/domain/lines";
import { type ReadTool } from "./types";

// The day's ATTENDANCE for the assistant, read-only: each department's
// man-power, present, absent and overtime as the tracking engine counts it —
// what the Shifts tab shows (the papers read with Read papers on the Plan
// Tracker, or the attendance typed on Shifts). The old roster tables
// (DeptDayHours, ShiftEntry) are not the count any more (Beda 09-12).

const TABS = ["shifts"] as const;
const DAY = { type: "string", format: "date" } as const;

interface DayInput {
  date: string;
  line?: ProductLine;
}

export const getShiftDayTool: ReadTool<DayInput> = {
  kind: "read",
  name: "get_shift_day",
  title: "Reading the day's attendance",
  description:
    "One day's attendance by department, exactly as the Shifts tab shows it — the tracking engine's count of the papers read with Read papers on the Plan Tracker and the attendance typed on Shifts: per line (TR transformers; LV, the panels and the meter boxes together: they share one paper and one roster) and department its total man-power, present, absent, the people on overtime and the man-hours they make (present × the day shift + overtime people × the overtime period, Settings), and how the day stands — recorded (from the papers, or typed) or not (the engine carries the last recorded figure, or the fixed forklift count). Read-only: attendance is recorded with Read papers or typed on Shifts.",
  schema: {
    type: "object",
    properties: { date: DAY, line: { type: "string", enum: [...PRODUCT_LINES], description: "One line only — every line when left out. LV and MB give the same shared attendance." } },
    required: ["date"],
    additionalProperties: false,
  },
  tabs: TABS,
  status: (i) => `Reading the attendance of ${i.date}`,
  async run(i) {
    const [eng, hrs] = await Promise.all([engineShifts(i.date), getShiftHours()]);
    if (!eng) return { ok: false, text: "The tracking data could not be read for that day, or there is none yet." };
    const manHours = (present: number, overtime: number) => Math.round(attendanceHours({ present, overtime }, hrs.short, hrs.overtime).hours * 10) / 10;
    return {
      ok: true,
      text: JSON.stringify({
        date: i.date,
        shiftHours: { dayShift: hrs.short, overtimePerPerson: hrs.overtime },
        lines: eng.groups.filter((g) => !i.line || g.line === attendanceLineOf(i.line)).map((g) => ({
          line: g.line,
          departments: g.rows.map((r) => ({
            dept: r.dept, roster: r.total, present: r.present, absent: r.absent, overtimePeople: r.overtime, manHours: manHours(r.present, r.overtime),
            recorded: r.recorded ? (r.typed ? "typed on Shifts" : "from the papers") : "not recorded — carried / fixed",
          })),
        })),
      }),
      links: [{ label: "Shifts", href: `/shifts?day=${i.date}` }],
    };
  },
};

export const SHIFT_TOOLS = [getShiftDayTool] as const;
