import "server-only";
import { revalidatePath } from "next/cache";
import { WorkbookRefused, readWorkbook } from "@/lib/server/workbook";
import { importWeeklyPlan, type ImportBy, type ImportResult } from "@/lib/server/import";
import { PLAN_IMPORT_PERM, PLAN_KIND_LABEL, checkPlanParams, planParamsWords, type PlanImportParams } from "@/lib/domain/planImport";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";
import { priorWords } from "@/lib/domain/importGuard";
import { hasPerm } from "@/lib/server/auth";
import { UserError } from "@/lib/server/errors";
import { noteImport, priorImports, sha256Hex } from "@/lib/server/importFiles";
import type { User } from "@prisma/client";

// The weekly plan import's server side (on the Orders Registry's Weekly view): the workbook's sheets for the person
// to pick one, and the import itself — the weekly importer, a dry run first, the screens' refresh once it is for
// real. The monthly plans come in on the Plan Tracker (app/tracker/planUploadActions.ts).

/** The workbook's sheet names. Null when the file is a zip but no workbook; one that is no .xlsx, or opens to far
 *  more than a plan, throws WorkbookRefused. */
export async function readPlanWorkbook(buffer: ArrayBuffer): Promise<{ sheetNames: string[] } | null> {
  try {
    const book = await readWorkbook(buffer);
    return book.names.length === 0 ? null : { sheetNames: book.names };
  } catch (e) {
    if (e instanceof WorkbookRefused) throw e;
    return null;
  }
}

/** The plan file's sheet names, or why not in words (a UserError: refused by its size, or no workbook). */
export async function planBook(buffer: ArrayBuffer): Promise<{ sheetNames: string[] }> {
  let book;
  try {
    book = await readPlanWorkbook(buffer);
  } catch (e) {
    if (e instanceof WorkbookRefused) throw new UserError(e.message);
    throw e;
  }
  if (!book) throw new UserError("Could not read the file — make sure it is a valid Excel file.");
  return book;
}

export type PlanImportOutcome = { kind: "weekly"; result: ImportResult };

const SCREENS = ["/orders", "/tracker", "/trace", "/capacity", "/dashboard", "/"];

/** Run the weekly import — a dry run when `preview` — through the app's own importer. A real one (who, and the file's
 *  name, in `o.by`) writes the engine's rows of that week, the plan's one store (ADR 0029, ADR 0084), and refreshes the screens. */
export async function runPlanImport(buffer: ArrayBuffer, p: PlanImportParams, o: { preview: boolean; by?: ImportBy }): Promise<PlanImportOutcome> {
  const start = parseISODate(p.startDate);
  if (!start) return { kind: "weekly", result: { ok: false, error: "The plan's first day is not a real date." } };
  const result = await importWeeklyPlan(buffer, p.planNo, start, p.sheet, o.preview, o.by);
  if (result.ok && !o.preview) {
    for (const s of SCREENS) revalidatePath(s);
  }
  return { kind: "weekly", result };
}

/** The weekly plan's import as a person makes it — on the Orders Registry or through the API's propose_weekly_plan
 *  card (#603): the file and the parameters picked, held to the same checks whoever sent them (an admin with the
 *  plans.import key; the sheet, plan number and first oven day checked), then a dry run (`preview`) or the import.
 *  A file already imported (the same bytes, ImportFile) goes in for real again only when `again`; every real import is
 *  kept with the file's hash. A real import that failed is refused with its sentence. */
export async function importWeekly(
  user: User, buffer: ArrayBuffer, fileName: string, raw: { kind?: unknown; sheet?: unknown; planNo?: unknown; startDate?: unknown },
  o: { preview: boolean; again?: boolean },
): Promise<PlanImportOutcome & { params: PlanImportParams; prior: string | null }> {
  if (!user.isAdmin) throw new UserError("You may not import plans.", "forbidden");
  const book = await planBook(buffer);
  const checked = checkPlanParams(raw, book.sheetNames, factoryDayISO(new Date()));
  if ("problems" in checked) throw new UserError(checked.problems.join(" "));
  const params = checked.params;
  if (!hasPerm(user, PLAN_IMPORT_PERM)) throw new UserError(`You may not import the ${PLAN_KIND_LABEL[params.kind]} — ask the owner for its import key.`, "forbidden");
  const sha256 = sha256Hex(buffer);
  const before = (await priorImports("plan", [sha256])).get(sha256) ?? [];
  const prior = before.length ? priorWords(before[0]) : null;
  if (o.preview) return { ...(await runPlanImport(buffer, params, { preview: true })), params, prior };
  if (prior && !o.again) {
    throw new UserError(`This file was already imported (${prior}) — press Start over, pick it again and choose to import it again if it really must go in once more.`, "conflict");
  }
  const outcome = await runPlanImport(buffer, params, { preview: false, by: { id: user.id, name: user.name, fileName } });
  if (!outcome.result.ok) throw new UserError(outcome.result.error ?? "The import failed.");
  await noteImport({
    kind: "plan", file: { sha256, name: fileName.slice(0, 200), size: buffer.byteLength, importId: null }, own: [], line: "TR",
    about: planParamsWords(params), lines: outcome.result.orderCount ?? 0, again: !!prior, user,
  });
  return { ...outcome, params, prior };
}
