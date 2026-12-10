import { z } from "zod";
import { normalizePlantCode, serializePlantLines } from "@/lib/domain/plant";
import { formList, formText, formTick, id, typed } from "./common";

// Admin → Plant setup (app/admin/plant/actions.ts): places, work centres, machines and a machine's crew. A machine's
// own fields and its crew are judged by the plant's readers (machineRefusal, parseCrew) in the action.

/** A row's id when it is there (a new row sends none): null otherwise. */
const optionalId = z.preprocess((v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}, z.number().nullable());
/** A code typed: letters, digits, - and _, up to 20 — upper-cased; `message` when it is not one. */
const code = (message: string) => formText(100).transform(normalizePlantCode).pipe(z.string().min(1, { error: message }));
const required = (message: string) => typed(200, "name").pipe(z.string().min(1, { error: message }));
const ORDER = "The order is a whole number from 0.";
const sortOrder = z.preprocess((v) => (String(v ?? "").trim() === "" ? 0 : Number(String(v).trim())), z.number({ error: ORDER }).int({ error: ORDER }).min(0, { error: ORDER }).max(9999, { error: ORDER }));
/** The lines ticked, kept as the plant keeps them ("TR,LV"). */
const lines = formList.transform(serializePlantLines);
const active = formTick("true");

export const saveSiteSchema = z.object({
  id: optionalId,
  code: code("Enter the place's code: letters, digits, - and _, up to 20 (HALL-2)."),
  name: required("Enter the place's name."),
  sortOrder,
});
export const setSiteActiveSchema = z.object({ id: id("Invalid place."), active });
export const deleteSiteSchema = z.object({ id: id("Invalid place.") });

export const saveWorkCenterSchema = z.object({
  id: optionalId,
  code: code("Enter the work centre's code: letters, digits, - and _, up to 20 (CUT-LASER)."),
  name: required("Enter the work centre's name."),
  siteId: optionalId,
  dept: formText(40),
  center: formText(40),
  lines,
  sortOrder,
});
export const setWorkCenterActiveSchema = z.object({ id: id("Invalid work centre."), active });
export const deleteWorkCenterSchema = z.object({ id: id("Invalid work centre.") });

export const saveMachineSchema = z.object({
  id: optionalId,
  workCenterId: optionalId,
  code: formText(100),
  name: typed(200, "name"),
  planCode: typed(100, "plan code"),
  thkMinMm: formText(20),
  thkMaxMm: formText(20),
  lines,
  sortOrder,
  note: typed(500, "note"),
});
export const setMachineActiveSchema = z.object({ id: id("Invalid machine."), active });
export const saveMachineCrewSchema = z.object({ machineId: id("Invalid machine."), crew: typed(100_000, "crew list") });
