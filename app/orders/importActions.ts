"use server";

import { action } from "@/lib/server/action";
import { hasPerm } from "@/lib/server/auth";
import { readPlanWorkbook, runPlanImport, type PlanImportOutcome } from "@/lib/server/planImport";
import { UserError } from "@/lib/server/errors";
import { factoryDayISO } from "@/lib/domain/dates";
import { PLAN_IMPORT_PERM, PLAN_KIND_LABEL, checkPlanParams, planParamsWords } from "@/lib/domain/planImport";
import { noteImport, priorImports, sha256Hex } from "@/lib/server/importFiles";
import { priorWords, type PriorImport } from "@/lib/domain/importGuard";
import { planFileSheetsSchema, runPlanImportSchema } from "@/lib/schemas/planImport";
import type { User } from "@prisma/client";

/** Importing plans is an admin's (and, per plan, its import key's). */
function mayImport(user: User) {
  if (!user.isAdmin) throw new UserError("You may not import plans.", "forbidden");
}

/** The file read as a workbook; refused when it is not one. */
async function bookOf(buffer: ArrayBuffer) {
  const book = await readPlanWorkbook(buffer);
  if (!book) throw new UserError("Could not read the file — make sure it is a valid Excel file.");
  return book;
}

/** The weekly plan's import itself (on the Orders Registry): the file and the parameters the AI read settled, run through the
 *  app's own importer — a dry run when `preview` is on (the page re-checks a choice with it), for real otherwise. The
 *  parameters are held to the same checks whoever sent them, and to the plans.import key.
 *  A file already imported (the same bytes, by their SHA-256 — ImportFile) is imported for real again only
 *  when that was chosen (`again`): a plan re-imported replaces what was changed in the app since. Every real
 *  import is kept with the file's hash, so the file picked again says who imported it and when.
 *  Answers the import's outcome: a dry run's report (refused or not, it is what the page shows), or a real import's;
 *  a real import that failed is refused with its sentence. */
export const runPlanImportAction = action(runPlanImportSchema, "signedIn", async ({ file, params: raw, preview, again }, { user }): Promise<PlanImportOutcome> => {
  mayImport(user);
  const buffer = await file.arrayBuffer();
  const book = await bookOf(buffer);
  const checked = checkPlanParams(raw, book.sheetNames, factoryDayISO(new Date()));
  if ("problems" in checked) throw new UserError(checked.problems.join(" "));
  const params = checked.params;
  if (!hasPerm(user, PLAN_IMPORT_PERM)) throw new UserError(`You may not import the ${PLAN_KIND_LABEL[params.kind]} — ask the owner for its import key.`, "forbidden");
  if (preview) return runPlanImport(buffer, params, { preview });
  const sha256 = sha256Hex(buffer);
  const prior = (await priorImports("plan", [sha256])).get(sha256) ?? [];
  if (prior.length > 0 && !again) {
    throw new UserError(`This file was already imported (${priorWords(prior[0])}) — press Start over, pick it again and choose to import it again if it really must go in once more.`, "conflict");
  }
  const outcome = await runPlanImport(buffer, params, { preview, by: { id: user.id, name: user.name, fileName: file.name } });
  if (!outcome.result.ok) throw new UserError(outcome.result.error ?? "The import failed.");
  await noteImport({
    kind: "plan", file: { sha256, name: file.name.slice(0, 200), size: file.size, importId: null }, own: [], line: "TR",
    about: planParamsWords(params), lines: outcome.result.orderCount ?? 0, again: prior.length > 0, user,
  });
  return outcome;
}, "import the plan");

/** A plan file picked by hand (the AI's read is off — lib/server/aiImports.ts): its sheets, for the
 *  person to pick one, and its imports before (the same bytes), said before anything is run. */
export const planFileSheets = action(planFileSheetsSchema, "signedIn", async ({ file }, { user }): Promise<{ sheets: string[]; prior: PriorImport[] }> => {
  mayImport(user);
  const buffer = await file.arrayBuffer();
  const book = await bookOf(buffer);
  const sha256 = sha256Hex(buffer);
  return { sheets: book.sheetNames, prior: (await priorImports("plan", [sha256])).get(sha256) ?? [] };
}, "read the file");
