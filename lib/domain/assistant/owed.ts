// The papers a day still owes, as the chat draws them (#1419): each department by its two shifts.

/** in = recorded, waiting = read and waiting for the press, coming = said to be coming, later = its shift is not over,
 *  none = no work is expected. */
export type OwedCell = "in" | "waiting" | "coming" | "missing" | "later" | "none";
export const OWED_SHIFTS = ["Day", "Night"] as const;
export interface OwedShown {
  day: string; rows: { dept: string; Day: OwedCell; Night: OwedCell }[];
  /** Machines that work the shift most days and wrote nothing on it. */ machines: { machine: string; shift: string; coming: boolean }[];
}
