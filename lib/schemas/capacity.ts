import { z } from "zod";
import { formFirst, formText, id } from "./common";

// Planning → Capacity (app/capacity/actions.ts): the day's mix, a simulation, and the setup (machines' shifts, labour
// pools, items and their steps). The figures are judged by Capacity's own readers (parseMix, parseSimInput,
// readCapNumber, machineCapRefusal, stepRefusal) with their sentences.

/** A form's field as text: its first value (a ticked box sends "true" before its hidden "false"), trimmed. */
const field = formFirst(formText(1000));
const fields = <K extends string>(...names: K[]) => Object.fromEntries(names.map((n) => [n, field])) as Record<K, typeof field>;
/** A row's id when it is there (a new row sends none): null otherwise. */
const optionalId = z.preprocess((v) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 ? n : null;
}, z.number().nullable());

export const readDailySchema = z.object({ mix: z.unknown(), kva: z.unknown() });
export const readSimulationSchema = z.object({ sim: z.unknown() });
export const saveScenarioSchema = z.object({ name: z.preprocess((v) => String(v ?? "").trim().slice(0, 120), z.string().min(1, { error: "Give the simulation a name." })), sim: z.unknown() });
export const scenarioSchema = z.object({ id: id("Invalid simulation.") });

export const saveMachineCapacitySchema = z.object({ id: id("Invalid machine."), ...fields("units", "shiftsPerDay", "shiftHours", "otHours", "availPct") });
export const saveLabourSchema = z.object(fields("pool", "mhPerDay", "note"));
export const saveItemSchema = z.object({ id: optionalId, ...fields("targetPerDay", "name", "active", "line", "code") });
export const saveStepSchema = z.object({
  id: optionalId,
  itemId: optionalId,
  workCenterId: optionalId,
  ...fields("seq", "machineCodes", "labourPool", "kvaFrom", "fgCode", "setupMin", "loadMin", "runMin", "finishMin", "ratePerDay", "operators", "helpers", "manMin", "confidence", "source", "note", "active"),
});
export const deleteStepSchema = z.object({ id: id("Invalid step.") });
