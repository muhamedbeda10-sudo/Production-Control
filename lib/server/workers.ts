import "server-only";
import { prisma } from "@/lib/db";
import type { WorkerDept, WorkerSection } from "@/lib/domain/workerSections";
import { factoryDayISO, toISODate } from "@/lib/domain/dates";
import { parseWorkerSections, serializeWorkerDepts, workerDepts } from "@/lib/domain/workers";
import { shiftCodeOr, type ShiftCode } from "@/lib/domain/shifts";

export { parseWorkerSections, serializeWorkerDepts };

// The shop-floor people: counted on the shift log and handed consumables.
// They are NOT app accounts — a welder rarely has a login. The admin keeps
// the list.

export interface WorkerDTO {
  id: number;
  /** The badge number — what the shop floor types to identify the man. */
  empId: string;
  name: string;
  jobTitle: string | null;
  /** The welder's stamp — the letter he punches into what he welds. */
  stamp: string | null;
  /** The sections the man is registered in (Laser Cutting TX, Welding USS/LV …). */
  sections: WorkerSection[];
  /** The departments those sections record on — what the dropdowns ask for. The
   *  shift log reads only the ones that keep a shift record (LeakTest and
   *  Quality do not). */
  depts: WorkerDept[];
  active: boolean;
  /** ISO day he is away until (inclusive), null when at work. */
  vacationUntil: string | null;
  /** Away today — the column on the workers page, absent by default on the shift log. */
  onVacation: boolean;
  /** The shift he usually works: what the shift log's "Usual" sets a not-set day to. */
  usualShift: ShiftCode;
}

function toDTO(w: {
  id: number; empId: string; name: string; jobTitle: string | null; stamp: string | null;
  depts: string; active: boolean; vacationUntil: Date | null; usualShift: string;
}): WorkerDTO {
  const sections = parseWorkerSections(w.depts);
  const vacationUntil = w.vacationUntil ? toISODate(w.vacationUntil) : null;
  return {
    id: w.id, empId: w.empId, name: w.name, jobTitle: w.jobTitle, stamp: w.stamp,
    sections, depts: workerDepts(sections), active: w.active,
    vacationUntil, onVacation: vacationUntil !== null && vacationUntil >= factoryDayISO(new Date()),
    usualShift: shiftCodeOr(w.usualShift),
  };
}



/** Everyone on the list, admin order (active first, then by badge number —
 *  the sheet the admin is copying from is ordered that way). */
export async function getAllWorkers(): Promise<WorkerDTO[]> {
  const rows = await prisma.worker.findMany({ orderBy: [{ active: "desc" }, { empId: "asc" }] });
  return rows.map(toDTO);
}
