"use server";

import { revalidatePath } from "next/cache";
import type { User } from "@prisma/client";
import { hasPerm } from "@/lib/server/auth";
import { Refusal, action, refuse } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { planPermKey } from "@/lib/domain/permissions";
import { reviewPlanFile, savePlanFile, trackingInputs, type PlanFile } from "@/lib/server/tracking";
import { WorkbookRefused, gridOf, readWorkbook, type Book } from "@/lib/server/workbook";
import { monthOfName, orderMonthsOf, orderOf, planMonthsOf, readTxPlanSheet, typedOrderFile, type TypedOrder } from "@/lib/tracking/planUpload";
import { boxOrderMonthsOf, boxOrderOf, boxPlanMonthsOf, readBoxPlanSheet, typedBoxOrderFile, type BoxLine, type TypedBoxOrder } from "@/lib/tracking/boxPlanUpload";
import { confirmOrderSchema, confirmPlanFileSchema, orderFormSchema, planFileSchema, typedOrderSchema, type MonthlyPlan } from "@/lib/schemas/planUpload";
import type { z } from "zod";

// "Plan orders" on the Plan Tracker (Beda 09-12 18:01, D219; LV / MB #243): a monthly plan file — the transformers'
// (TX), the LV panels' (Sub-Station) or the meter boxes' — is read, compared with its plan list and reviewed (new
// orders, changed quantities, orders whose figures move) before anything is written; Confirm writes it. The same file
// is read again on Confirm and refused if the list changed in between. One order by hand goes the same way.
// A file (or an order) the readers refuse answers what is wrong with it beside the sentence: `detail.issues`
// (ADR 0035, refuse()). No AI reads a plan file (Beda 13-12, #591): one in another layout is refused.

export type PlanKind = MonthlyPlan;
const NAME: Record<PlanKind, string> = { TX: "transformer", LV: "LV panel", MB: "meter box" };

const NOT_LOADED = "The plan list is not loaded yet — try again in a minute.";
const refresh = () => { for (const p of ["/tracker", "/dashboard", "/"]) revalidatePath(p); };

/** What a plan file or a typed order is refused for, beside the sentence. */
export type PlanIssues = { issues: string[] };

/** Who changes the plan (file or one order): the plan's key, else refused (`forbidden`). */
type Editor = { id: number; name: string | null };
function editorOf(user: User, k: PlanKind): Editor {
  if (!hasPerm(user, planPermKey(k))) throw new UserError(`Changing the ${NAME[k]} plan is not among your rights — ask the admin.`, "forbidden");
  return { id: user.id, name: user.name ?? user.email ?? null };
}
const notLoaded = () => new UserError(NOT_LOADED, "error");

/** The plan file's sheet: the sheet of the file name's month, else the one sheet named after a month (MM-YYYY), else
 *  the only sheet — read from A1, so row 3 is the sheet's row 3. */
async function sheetOf(f: File): Promise<{ sheet: string; grid: unknown[][] }> {
  let book: Book;
  try {
    book = await readWorkbook(await f.arrayBuffer());
  } catch (e) {
    throw new UserError(e instanceof WorkbookRefused ? e.message : "Could not read the file — make sure it is an Excel file.");
  }
  const named = book.names.filter((n) => monthOfName(n)), want = monthOfName(f.name);
  if (!book.names.length) throw new UserError("The file has no sheet.");
  const sheet = named.find((n) => monthOfName(n) === want) ?? (named.length === 1 ? named[0] : book.names.length === 1 ? book.names[0] : null);
  if (!sheet) throw new UserError(`The file has ${named.length > 1 ? "several month sheets" : "several sheets"} (${book.names.join(", ")}): name the file after its month (MM-YYYY) or keep one sheet.`);
  return { sheet, grid: gridOf(book, sheet) };
}

/** The file read into plan rows by the reader's own columns. Refused with its issues. */
async function readFile({ plan: kind, file: f }: z.output<typeof planFileSchema>): Promise<PlanFile | Refusal<PlanIssues>> {
  const { grid, sheet } = await sheetOf(f);
  const file = kind === "TX" ? readTxPlanSheet(grid, sheet, f.name) : readBoxPlanSheet(kind, grid, sheet, f.name);
  if (file.issues.length) return refuse("The file cannot go in as it is:", { issues: file.issues });
  return file;
}

/** A plan file (or a typed order as one) compared with the list: nothing is written. `fix`: the MOs whose model
 *  differences apply (#400). */
async function reviewOf(file: PlanFile | Refusal<PlanIssues>, fix: ReadonlySet<string> = new Set()) {
  if (file instanceof Refusal) return file;
  const review = await reviewPlanFile(file, fix);
  if (!review) throw notLoaded();
  return review;
}
/** A reviewed plan file (or typed order) into the plan list, unless the list moved since (`stale`, said as given). */
async function saveOf(file: PlanFile | Refusal<PlanIssues>, at: number, by: Editor, source: string, stale: string, opts: { fix?: ReadonlySet<string>; reason?: string } = {}) {
  if (file instanceof Refusal) return file;
  const res = await savePlanFile(file, at, by, source, opts);
  if ("stale" in res) throw new UserError(stale, "stale");
  if ("why" in res) throw new UserError(res.why);
  refresh();
  return res;
}

/** Read the file and compare it with the list: nothing is written. */
export const reviewPlanUpload = action(planFileSchema, "signedIn", async (input, { user }) => {
  editorOf(user, input.plan);
  return reviewOf(await readFile(input), new Set(input.fix));
}, "read the plan");

const STALE_FILE = "The plan list changed since this review (a paper or another upload): here is the file reviewed again.";

/** Confirm: the reviewed file into the plan list (with the model differences ticked: `fix`). Answers what was added
 *  and changed. */
export const confirmPlanUpload = action(confirmPlanFileSchema, "signedIn", async (input, { user }) => {
  const by = editorOf(user, input.plan);
  const name = input.file.name.slice(0, 300), fix = new Set(input.fix);
  // the file is the reason for what it changes (an order cancelled by it, a model ticked to its)
  return saveOf(await readFile(input), input.at, by, name, STALE_FILE, { fix, reason: `as the plan file ${name}` });
}, "save the plan");

// ---------- one order by hand (Beda 09-12 18:01: plans uploaded AND added / edited by hand) ----------

/** One typed order of a plan: the transformers' form, or the panels' / meter boxes'. */
export type AnyTypedOrder = { plan: "TX"; order: TypedOrder } | { plan: BoxLine; order: TypedBoxOrder };

/** The form's start: the months an order can go into, and an order of the list when its MO is typed: its row of
 *  `month` (else its first), with every month it sits in (`orderMonths`: two or more = the person picks which, REC-7). */
export const orderForm = action(orderFormSchema, "signedIn", async ({ plan: k, mo, month }, { user }): Promise<{ months: string[]; order: TypedOrder | TypedBoxOrder | null; orderMonths: string[] }> => {
  editorOf(user, k);
  const inp = await trackingInputs();
  if (!inp) throw notLoaded();
  const typed = mo?.trim() ? mo : null;
  const m = month || undefined;
  if (k === "TX") return { months: planMonthsOf(inp.plans.TX), order: typed ? orderOf(inp.plans.TX, typed, m) : null, orderMonths: typed ? orderMonthsOf(inp.plans.TX, typed) : [] };
  return { months: boxPlanMonthsOf(k, inp.plans[k]), order: typed ? boxOrderOf(k, inp.plans[k], typed, m) : null, orderMonths: typed ? boxOrderMonthsOf(k, inp.plans[k], typed) : [] };
}, "open the order");

/** The typed order as a file of one line; an order of the list is taken from the list (its row of the month typed:
 *  an MO in two months changes the month picked, REC-7), its quantity (and a TX one's remark) typed. Refused with
 *  what is wrong with it. */
async function orderFile(t: z.output<typeof typedOrderSchema>): Promise<PlanFile | Refusal<PlanIssues>> {
  const inp = await trackingInputs();
  if (!inp) throw notLoaded();
  const { mo } = t.order;
  const month = t.order.month || undefined;
  const file = t.plan === "TX"
    ? typedOrderFile(t.order, mo ? orderOf(inp.plans.TX, mo, month) : null, planMonthsOf(inp.plans.TX))
    : typedBoxOrderFile(t.plan, t.order, mo ? boxOrderOf(t.plan, inp.plans[t.plan], mo, month) : null, boxPlanMonthsOf(t.plan, inp.plans[t.plan]));
  return file.issues.length ? refuse("Fix these first:", { issues: file.issues }) : file;
}

/** Review one order: the same review as a file of one line. */
export const reviewOrder = action(typedOrderSchema, "signedIn", async (t, { user }) => {
  editorOf(user, t.plan);
  return reviewOf(await orderFile(t));
}, "check the order");

/** Confirm one order. An order cancelled (quantity 0) or whose model is corrected is refused without a reason, which
 *  Change history keeps (#400). Answers what was added and changed. */
export const confirmOrder = action(confirmOrderSchema, "signedIn", async ({ typed: t, at }, { user }) => {
  const by = editorOf(user, t.plan);
  return saveOf(await orderFile(t), at, by, "typed on the Plan Tracker", "The plan list changed since this review: here is the order checked again.", { reason: t.reason });
}, "save the order");
