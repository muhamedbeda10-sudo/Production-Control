"use server";

import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { readPlanWorkbook, runPlanImport, type PlanImportOutcome } from "@/lib/server/planImport";
import { userMessage } from "@/lib/server/errors";
import { factoryDayISO } from "@/lib/domain/dates";
import { PLAN_IMPORT_MAX_BYTES, PLAN_KIND_LABEL, checkPlanParams, planKindLine, planKindPerm, planParamsWords } from "@/lib/domain/planImport";
import { noteImport, priorImports, sha256Hex } from "@/lib/server/importFiles";
import { priorWords, type PriorImport } from "@/lib/domain/importGuard";

/** The plan import itself (on the Orders Registry): the file and the parameters the AI read settled, run through the app's own
 *  importer — a dry run when `preview` is on (the page re-checks a choice with it), for real otherwise. The
 *  parameters are held to the same checks whoever sent them, and the kind of plan to its own import key.
 *  A file already imported (the same bytes, by their SHA-256 — ImportFile) is imported for real again only
 *  when that was chosen (`again`): a plan re-imported replaces what was changed in the app since. Every real
 *  import is kept with the file's hash, so the file picked again says who imported it and when. */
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
    const book = await readPlanWorkbook(buffer);
    if (!book) return { kind: "error", error: "Could not read the file — make sure it is a valid Excel file." };
    const checked = checkPlanParams((raw ?? {}) as Record<string, unknown>, book.sheetNames, factoryDayISO(new Date()));
    if ("problems" in checked) return { kind: "error", error: checked.problems.join(" ") };
    const params = checked.params;
    if (!hasPerm(user, planKindPerm(params.kind))) return { kind: "error", error: `You may not import the ${PLAN_KIND_LABEL[params.kind]} — ask the owner for its import key.` };
    // "add and update only" unless taking the month's other orders out is chosen on purpose
    const keepMissing = String(formData.get("missing") ?? "keep") !== "takeOut";
    const preview = formData.get("preview") === "on";
    if (preview) return await runPlanImport(buffer, params, { preview, keepMissing });
    const sha256 = sha256Hex(buffer);
    const prior = (await priorImports("plan", [sha256])).get(sha256) ?? [];
    if (prior.length > 0 && formData.get("again") !== "on") {
      return { kind: "error", error: `This file was already imported (${priorWords(prior[0])}) — press Start over, pick it again and choose to import it again if it really must go in once more.` };
    }
    const outcome = await runPlanImport(buffer, params, { preview, keepMissing });
    if (outcome.result.ok) {
      const lines = outcome.kind === "weekly" ? outcome.result.orderCount ?? 0 : (outcome.result.added ?? 0) + (outcome.result.existing ?? 0);
      await noteImport({
        kind: "plan", file: { sha256, name: file.name.slice(0, 200), size: file.size, importId: null }, own: [], line: planKindLine(params.kind).line,
        about: planParamsWords(params), lines, again: prior.length > 0, user,
      });
    }
    return outcome;
  } catch (e) {
    return { kind: "error", error: userMessage(e, "import the plan") };
  }
}

/** A plan file picked by hand (the AI's read is off — lib/server/aiImports.ts): its sheets, for the
 *  person to pick one, and its imports before (the same bytes), said before anything is run. */
export async function planFileSheets(formData: FormData): Promise<{ ok: true; sheets: string[]; prior: PriorImport[] } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page." };
  if (!user.isAdmin) return { ok: false, error: "You may not import plans." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose an Excel file." };
  if (file.size > PLAN_IMPORT_MAX_BYTES) return { ok: false, error: "The file is larger than 4 MB." };
  try {
    const buffer = await file.arrayBuffer();
    const book = await readPlanWorkbook(buffer);
    if (!book) return { ok: false, error: "Could not read the file — make sure it is a valid Excel file." };
    const sha256 = sha256Hex(buffer);
    const prior = (await priorImports("plan", [sha256])).get(sha256) ?? [];
    return { ok: true, sheets: book.sheetNames, prior };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read the file") };
  }
}
