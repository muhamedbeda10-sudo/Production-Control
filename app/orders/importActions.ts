"use server";

import { action } from "@/lib/server/action";
import { importWeekly, planBook, type PlanImportOutcome } from "@/lib/server/planImport";
import { UserError } from "@/lib/server/errors";
import { priorImports, sha256Hex } from "@/lib/server/importFiles";
import type { PriorImport } from "@/lib/domain/importGuard";
import { planFileSheetsSchema, runPlanImportSchema } from "@/lib/schemas/planImport";
import type { User } from "@prisma/client";

/** Importing plans is an admin's (and, per plan, its import key's). */
function mayImport(user: User) {
  if (!user.isAdmin) throw new UserError("You may not import plans.", "forbidden");
}

/** The weekly plan's import itself (on the Orders Registry): the file and the parameters the planner picked, through
 *  importWeekly (lib/server/planImport.ts, the same as the API's card) — a dry run when `preview` is on (the page
 *  re-checks a choice with it), for real otherwise. Answers the import's outcome. */
export const runPlanImportAction = action(runPlanImportSchema, "signedIn", async ({ file, params, preview, again }, { user }): Promise<PlanImportOutcome> => {
  const { kind, result } = await importWeekly(user, await file.arrayBuffer(), file.name, params, { preview, again });
  return { kind, result };
}, "import the plan");

/** A plan file picked: its sheets, for the
 *  person to pick one, and its imports before (the same bytes), said before anything is run. */
export const planFileSheets = action(planFileSheetsSchema, "signedIn", async ({ file }, { user }): Promise<{ sheets: string[]; prior: PriorImport[] }> => {
  mayImport(user);
  const buffer = await file.arrayBuffer();
  const book = await planBook(buffer);
  const sha256 = sha256Hex(buffer);
  return { sheets: book.sheetNames, prior: (await priorImports("plan", [sha256])).get(sha256) ?? [] };
}, "read the file");
