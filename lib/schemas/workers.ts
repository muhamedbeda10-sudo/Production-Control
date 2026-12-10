import { z } from "zod";
import { normalizeEmpId } from "@/lib/domain/workerSections";
import { isShiftCode, type ShiftCode } from "@/lib/domain/shifts";
import { formList, formText, formTick, id, typed } from "./common";

// Admin → Production Workers (app/admin/workers/actions.ts): a worker's card, his vacation, and the crews' usual shift.

export const UNKNOWN_SHIFT = "Pick the usual shift: Day or Night.";
const workerId = id("Invalid worker.");

/** The form's usual shift: undefined when it was not sent (a form from before the field, the assistant's older undo) —
 *  a new worker then takes the list's default and an edited one keeps his own. */
const usualShift = formText(10).pipe(z.custom<string>((s) => s === "" || isShiftCode(String(s)), { error: UNKNOWN_SHIFT }))
  .transform((s) => (s === "" ? undefined : (s as ShiftCode)));

const worker = {
  empId: typed(40, "worker's ID").transform(normalizeEmpId).pipe(z.string().min(1, { error: "Enter the worker's ID — it is what the shop floor types." })),
  name: typed(200, "name").pipe(z.string().min(1, { error: "Enter the worker's name." })),
  jobTitle: typed(200, "job title"),
  stamp: typed(40, "stamp").transform((s) => s.toUpperCase()),
  depts: formList.pipe(z.array(z.string()).min(1, { error: "Pick at least one section they work in." })),
  /** blank = at work; a day = away until then, inclusive */
  vacationUntil: formText(10),
  usualShift,
};

export const createWorkerSchema = z.object(worker);
export const updateWorkerSchema = z.object({ id: workerId, ...worker });
export const setWorkerActiveSchema = z.object({ id: workerId, active: formTick("on", "true") });
export const deleteWorkerSchema = z.object({ id: workerId });
export const setWorkerVacationSchema = z.object({ id: workerId, until: formText(10) });

const LIST = "The list could not be read — reload the page and try again.";
/** The crews' usual shifts, sent as JSON: [{ id, shift }], at most 1000. */
export const setUsualShiftsSchema = z.object({
  changes: z.preprocess((v) => {
    try {
      return JSON.parse(String(v ?? "[]"));
    } catch {
      return undefined;
    }
  }, z.array(z.object({
    id: z.preprocess(Number, z.number({ error: UNKNOWN_SHIFT }).int({ error: UNKNOWN_SHIFT })),
    shift: z.custom<ShiftCode>((v) => isShiftCode(String(v)), { error: UNKNOWN_SHIFT }),
  }, { error: UNKNOWN_SHIFT }), { error: LIST })
    .min(1, { error: "Nothing was changed." })
    .max(1000, { error: "Too many workers at once — save them in parts." })),
});
