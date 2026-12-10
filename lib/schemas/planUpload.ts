import { z } from "zod";
import { PLAN_IMPORT_MAX_BYTES } from "@/lib/domain/planImport";
import { typed } from "./common";

// "Plan orders" on the Plan Tracker (app/tracker/planUploadActions.ts): a monthly plan file (TX, LV, MB) or one order
// typed by hand. The file's rows and the typed order are judged by the plan readers (readTxPlanSheet,
// readBoxPlanSheet, typedOrderFile, typedBoxOrderFile), which list what is wrong.

/** The plan: the transformers' (TX, the default of a form that names none), the LV panels' or the meter boxes'. */
const plan = z.enum(["TX", "LV", "MB"], { error: "Pick the plan." });
const planOfForm = z.preprocess((v) => v ?? "TX", plan);

const file = z.instanceof(File, { error: "Choose the plan's Excel file." })
  .refine((f) => f.size > 0, { error: "Choose the plan's Excel file." })
  .refine((f) => f.size <= PLAN_IMPORT_MAX_BYTES, { error: "The file is larger than 4 MB." });

/** The plan file (and, for the AI's column map, `columns`: the map taken, as JSON). */
export const planFileSchema = z.object({ plan: planOfForm, file, columns: typed(50_000, "column map") });
/** Confirm: the file again, and the plan list's state it was reviewed against (`at`). */
export const confirmPlanFileSchema = planFileSchema.extend({ at: z.coerce.number({ error: "Review the file again." }) });

const s = (max: number) => z.string().max(max).optional();
/** A typed quantity: a number (not one: NaN, which the plan's reader refuses with its sentence). */
const qty = z.preprocess(Number, z.number().or(z.nan()));
const txOrder = z.object({
  month: z.string().max(20), mo: z.string().max(80), bom: z.string().max(120), qty,
  fg: s(120), soi: s(120), kva: z.number().nullable().optional(), kv: s(40), type: s(80), remark: s(1000), coreOsp: z.boolean().optional(), tankOsp: z.boolean().optional(),
});
const boxOrder = z.object({
  month: z.string().max(20), mo: z.string().max(80), product: z.string().max(200), fg: z.string().max(120), qty,
  soi: s(120), design: s(200), sec: s(120), osp: z.boolean().optional(),
});
/** One order typed by hand: the transformers' form, or the panels' / meter boxes'. */
export const typedOrderSchema = z.discriminatedUnion("plan", [
  z.object({ plan: z.literal("TX"), order: txOrder }),
  z.object({ plan: z.enum(["LV", "MB"]), order: boxOrder }),
], { error: "Pick the plan." });
export const confirmOrderSchema = z.object({ typed: typedOrderSchema, at: z.number({ error: "Check the order again." }) });

/** The form's start: the plan, and an order of the list when its MO is typed (its row of `month`, else its first). */
export const orderFormSchema = z.object({ plan, mo: z.string().max(80).nullish(), month: z.string().max(20).nullish() });
