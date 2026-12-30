// The paper a machine owes (R025, docs/system.md, #1326): a machine that worked a shift on most of the factory's last working days
// and wrote nothing on that shift of the day is asked about: it did not work, or its paper is coming. A question only,
// no figure moves. Pure.
import { isOff } from "./engine";
import type { MarkLine } from "@/lib/domain/paperCells";
import type { PaperAnswer } from "@/lib/domain/paperAnswers";
import { shiftStarted, type FactoryNow, type ShiftName } from "./intake";
import { machineName } from "./machineDays";
import { rowDept } from "./paperGrid";
import type { LogEntry } from "./recordingLog";
import type { MissingPaper } from "./papersNudge";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { serialOf } from "@/lib/domain/dates";

const isOffDay = (day: string, offDays: string) => { const at = serialOf(day); return at !== null && isOff(at, offDays); };

/** Asked about = it wrote that shift on at least `least` of the last `days` working days with papers. */
export const EXPECTED = { days: 10, least: 8 } as const;

/** How an answer is kept (`QualityAccepted.mark`). */
export const answerMark = (say: PaperAnswer, day: string, shift: ShiftName, who: string) => [say, day, shift, machineName(who).toLowerCase()].join("|");

export interface MachineAsk { machine: string; shift: ShiftName; /** Of the last working days with papers, how many it wrote this shift on. */ worked: number; of: number; dept: string; coming: boolean }

/** What was said to have not worked a shift: a machine, or a department. */
export interface Quiet { who: string; shift: ShiftName; /** One line of the department alone. */ line?: MarkLine }

/** A shift is over once the next one begins. */
export const shiftEnded = (day: string, shift: ShiftName, now: FactoryNow) => (shift === "Day" ? shiftStarted(day, "Night", now) : shiftStarted(addDaysISO(day, 1), "Day", now));

type Row = Pick<LogEntry, "day" | "shift" | "machine" | "stage" | "part" | "line" | "voided">;

/** The machines to ask about on a day. Those of a department whose own paper of the shift is missing are not asked about:
 *  the department is (`under` names them); `quiet` = those said to have not worked; one of a department, or of its line, said to have made nothing (`none`) is
 *  spoken for. `rows` = every recorded row, extra work too; `marks` = what was answered. */
export function machineAsks(x: { day: string; rows: readonly Row[]; offDays: string; missing: readonly MissingPaper[]; none: readonly Quiet[]; marks: ReadonlySet<string>; now: FactoryNow }): { asks: MachineAsk[]; under: MachineAsk[]; quiet: Quiet[] } {
  if (isOffDay(x.day, x.offDays)) return { asks: [], under: [], quiet: [] };
  const live = x.rows.filter((r) => !r.voided && machineName(r.machine));
  const days = [...new Set(live.map((r) => r.day))].filter((d) => d < x.day && !isOffDay(d, x.offDays)).sort().slice(-EXPECTED.days), within = new Set(days);
  const by = new Map<string, { machine: string; shift: ShiftName; days: Set<string>; last: Row; here: boolean }>();
  for (const r of live) {
    if (r.day !== x.day && !within.has(r.day)) continue;
    const shift = r.shift === "Day" || r.shift === "Night" ? r.shift : null;
    if (!shift) continue;
    const machine = machineName(r.machine), k = `${machine.toLowerCase()}|${shift}`, m = by.get(k) ?? { machine, shift, days: new Set<string>(), last: r, here: false };
    if (r.day === x.day) m.here = true; else m.days.add(r.day);
    if (r.day >= m.last.day) m.last = r;
    by.set(k, m);
  }
  const asks: MachineAsk[] = [], under: MachineAsk[] = [], quiet: Quiet[] = [];
  for (const m of by.values()) {
    if (m.here || m.days.size < EXPECTED.least || !shiftEnded(x.day, m.shift, x.now)) continue;
    if (x.marks.has(answerMark("nowork", x.day, m.shift, m.machine))) { quiet.push({ who: m.machine, shift: m.shift }); continue; }
    const dept = rowDept(m.last);
    if (x.none.some((n) => n.who === dept && n.shift === m.shift && (!n.line || n.line === m.last.line))) continue;
    const ask = { machine: m.machine, shift: m.shift, worked: m.days.size, of: days.length, dept, coming: x.marks.has(answerMark("coming", x.day, m.shift, m.machine)) };
    (x.missing.some((p) => p.dept === dept && p.shift === m.shift) ? under : asks).push(ask);
  }
  const order = (a: MachineAsk, b: MachineAsk) => a.shift.localeCompare(b.shift) || a.machine.localeCompare(b.machine, "en", { numeric: true });
  return { asks: asks.sort(order), under: under.sort(order), quiet };
}
