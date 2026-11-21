"use server";

import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { readPlanWorkbook, runPlanImport, type PlanImportOutcome } from "@/lib/server/planImport";
import { userMessage } from "@/lib/server/errors";
import { factoryDayISO } from "@/lib/domain/dates";
import { PLAN_IMPORT_MAX_BYTES, PLAN_KIND_LABEL, checkPlanParams, planKindPerm } from "@/lib/domain/planImport";

/** The plan import itself (on the Orders Registry): the file and the parameters the AI read settled, run through the app's own
 *  importer — a dry run when `preview` is on (the page re-checks a choice with it), for real otherwise. The
 *  parameters are held to the same checks whoever sent them, and the kind of plan to its own import key. */
export async function runPlanImportAction(formData: FormData): Promise<PlanImportOutcome | { kind: "error"; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { kind: "error", error: "You are not logged in — refresh the page." };
  if (!user.isAdmin) return { kind: "error", error: "You may not import plans." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { kind: "error", error: "Choose an Excel file." };
  if (file.size > PLAN_IMPORT_MAX_BYTES) return { kind: "error", error: "The file is larger than 4 MB." };
  let raw: unknown;
  try {
    raw = JSON.parse(String(formData.get("params") ?? ""));
  } catch {
    return { kind: "error", error: "The import's details are missing — read the file again." };
  }
  try {
    const buffer = await file.arrayBuffer();
    const book = readPlanWorkbook(buffer);
    if (!book) return { kind: "error", error: "Could not read the file — make sure it is a valid Excel file." };
    const checked = checkPlanParams((raw ?? {}) as Record<string, unknown>, book.sheetNames, factoryDayISO(new Date()));
    if ("problems" in checked) return { kind: "error", error: checked.problems.join(" ") };
    const params = checked.params;
    if (!hasPerm(user, planKindPerm(params.kind))) return { kind: "error", error: `You may not import the ${PLAN_KIND_LABEL[params.kind]} — ask the owner for its import key.` };
    // "add and update only" unless taking the month's other orders out is chosen on purpose
    const keepMissing = String(formData.get("missing") ?? "keep") !== "takeOut";
    return await runPlanImport(buffer, params, { preview: formData.get("preview") === "on", keepMissing });
  } catch (e) {
    return { kind: "error", error: userMessage(e, "import the plan") };
  }
}
