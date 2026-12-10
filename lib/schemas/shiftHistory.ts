import { z } from "zod";
import { formJson, formText } from "./common";

// Shifts → History: a recorded day (or days) deleted for some departments (app/shifts/historyActions.ts). The days
// and departments are judged by the action (real dates, none to come, departments the shift log records).

/** The departments, comma-separated ("Punching,Bending"). */
const depts = formText(2000).transform((s) => s.split(",").map((d) => d.trim()).filter(Boolean));

export const deleteShiftDaySchema = z.object({ date: formText(40), depts });

/** The days, sent as a JSON list of "YYYY-MM-DD". */
export const deleteShiftDaysSchema = z.object({
  dates: formJson(z.array(z.string(), { error: "Choose valid recorded days." }).min(1, { error: "Choose at least one recorded day." })),
  depts,
});
