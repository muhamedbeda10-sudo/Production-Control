import { z } from "zod";
import { PLAN_IMPORT_MAX_BYTES } from "@/lib/domain/planImport";
import { formTick } from "./common";

// The weekly plan's import on the Orders page (app/orders/importActions.ts): the file, and the import's details the
// AI's read (or the planner's picks) settled — held to checkPlanParams against the file's sheets in the action.

const file = z.instanceof(File, { error: "Choose an Excel file." })
  .refine((f) => f.size > 0, { error: "Choose an Excel file." })
  .refine((f) => f.size <= PLAN_IMPORT_MAX_BYTES, { error: "The file is larger than 4 MB." });

export const planFileSheetsSchema = z.object({ file });

export const runPlanImportSchema = z.object({
  file,
  /** The import's details, as JSON (an object: checkPlanParams judges it). */
  params: z.preprocess((v) => {
    try {
      return JSON.parse(String(v ?? ""));
    } catch {
      return undefined;
    }
  }, z.record(z.string(), z.unknown(), { error: "The import's details are missing — read the file again." })),
  /** A dry run (the page re-checks a choice with it). */
  preview: formTick(),
  /** Import a file already imported once more (chosen). */
  again: formTick(),
});
