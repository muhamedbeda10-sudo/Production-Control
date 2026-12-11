"use server";

import Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { aiStatusFor, apiKeyOf } from "@/lib/server/ai/access";
import { AI_FILES_OFF, aiImportsOn } from "@/lib/server/aiImports";
import { ENG } from "@/lib/tracking/engine";
import { READ_BUSY_TEXT, reserveRead } from "@/lib/server/ai/chatReservation";
import { failedCall, requestChars, requestCostUsd } from "@/lib/server/ai/meter";
import { AI_DENY_TEXT, callUsage } from "@/lib/domain/ai";
import {
  PLAN_COLUMNS_MODEL, PLAN_COLUMNS_ROWS, checkColumnMap, columnMapView, oddMos, planColumnsAnswer, planColumnsFormat, planColumnsPrompt, shownOf,
  type ColumnMap, type PlanColumnsKind,
} from "@/lib/domain/planColumns";
import type { User } from "@prisma/client";
import { hasPerm } from "@/lib/server/auth";
import { Refusal, action, refuse } from "@/lib/server/action";
import { UserError } from "@/lib/server/errors";
import { planPermKey } from "@/lib/domain/permissions";
import { reasonAsked, reviewPlanFile, savePlanFile, trackingInputs, type PlanFile } from "@/lib/server/tracking";
import { WorkbookRefused, gridOf, readWorkbook, type Book } from "@/lib/server/workbook";
import { planReadFailure } from "@/lib/domain/planImport";
import { monthOfName, orderMonthsOf, orderOf, planMonthsOf, readTxPlanSheet, typedOrderFile, type TypedOrder } from "@/lib/tracking/planUpload";
import { boxOrderMonthsOf, boxOrderOf, boxPlanMonthsOf, readBoxPlanSheet, typedBoxOrderFile, type BoxLine, type TypedBoxOrder } from "@/lib/tracking/boxPlanUpload";
import { confirmOrderSchema, confirmPlanFileSchema, orderFormSchema, planFileSchema, typedOrderSchema } from "@/lib/schemas/planUpload";
import type { z } from "zod";

// "Plan orders" on the Plan Tracker (Beda 09-12 18:01, D219; LV / MB #243): a monthly plan file — the transformers'
// (TX), the LV panels' (Sub-Station) or the meter boxes' — is read, compared with its plan list and reviewed (new
// orders, changed quantities, orders whose figures move) before anything is written; Confirm writes it. The same file
// is read again on Confirm and refused if the list changed in between. One order by hand goes the same way.
// A file (or an order) the readers refuse answers what is wrong with it beside the sentence: `detail.issues`, and
// `detail.layout` when it is refused for its layout, so the AI may be asked for the columns (ADR 0035, refuse()).

export type PlanKind = PlanColumnsKind;
const NAME: Record<PlanKind, string> = { TX: "transformer", LV: "LV panel", MB: "meter box" };

const NOT_LOADED = "The plan list is not loaded yet — try again in a minute.";
/** Room for the column map's JSON answer. */
const COLUMNS_MAX_TOKENS = 1_000;
const refresh = () => { for (const p of ["/tracker", "/dashboard", "/"]) revalidatePath(p); };

/** What a plan file or a typed order is refused for, beside the sentence. */
export type PlanIssues = { issues: string[]; layout?: true };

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

/** The file read into plan rows: by the reader's own columns, or by the column map the person took from the AI
 *  (`columns`, checked again here). Refused with its issues (and `layout` when refused for its layout). */
async function readFile({ plan: kind, file: f, columns }: z.output<typeof planFileSchema>): Promise<PlanFile | Refusal<PlanIssues>> {
  const { grid, sheet } = await sheetOf(f);
  let map: ColumnMap | undefined;
  if (columns) {
    let parsed: unknown;
    try { parsed = JSON.parse(columns); } catch { throw new UserError("The column map could not be read — ask the AI again."); }
    const checked = checkColumnMap(kind, parsed, shownOf(grid));
    if ("problems" in checked) return refuse("The column map does not fit this file:", { issues: checked.problems });
    map = checked.map;
  }
  const file = kind === "TX" ? readTxPlanSheet(grid, sheet, f.name, map) : readBoxPlanSheet(kind, grid, sheet, f.name, map);
  if (map) file.issues.push(...oddMos(kind, file.lines.map((l) => String(l[ENG.PLAN[kind].mo]))));
  if (file.issues.length) return refuse("The file cannot go in as it is:", file.layout ? { issues: file.issues, layout: true as const } : { issues: file.issues });
  return file;
}

/** The AI finds the columns of a plan file whose layout changed (#248, ADR 0028): it is shown the sheet's top rows
 *  and says which column holds each field; the map is checked and shown, and the person reviews the file with it.
 *  No figure is read by the AI. The assistant's access and caps hold, and the read is counted (AiUsage). */
export const findPlanColumns = action(planFileSchema, "signedIn", async ({ plan: kind, file: f }, { user }) => {
  // the cheap refusals before the file is opened
  if (!(await aiImportsOn(user))) throw new UserError(AI_FILES_OFF, "forbidden");
  const apiKey = apiKeyOf();
  if (!apiKey) throw new UserError("The server has no Claude API key — ask the admin.", "error");
  editorOf(user, kind);
  const { sheet, grid } = await sheetOf(f);
  const name = f.name;
  const status = await aiStatusFor(user);
  if (!status.ok) throw new UserError(AI_DENY_TEXT[status.reason!], "forbidden");
  // only the rows the AI sees are kept through the call
  const top = grid.slice(0, PLAN_COLUMNS_ROWS), shown = shownOf(top);
  const call = {
    model: PLAN_COLUMNS_MODEL, max_tokens: COLUMNS_MAX_TOKENS,
    output_config: { format: planColumnsFormat(kind) },
    messages: [{ role: "user" as const, content: planColumnsPrompt(kind, sheet, top) }],
  };
  const chars = requestChars(call);
  const place = await reserveRead({
    userId: user.id, model: PLAN_COLUMNS_MODEL, question: `📥 Plan columns (${kind}): ${name.slice(0, 120)}`,
    reserveUsd: requestCostUsd(PLAN_COLUMNS_MODEL, chars, COLUMNS_MAX_TOKENS), check: () => aiStatusFor(user),
  });
  if ("busy" in place) throw new UserError(READ_BUSY_TEXT, "conflict");
  if ("deny" in place) throw new UserError(AI_DENY_TEXT[place.deny], "forbidden");
  const startedAt = Date.now(), usage = place.usage;
  let res: Anthropic.Message;
  try {
    res = await new Anthropic({ apiKey, maxRetries: 2, timeout: 90_000 }).messages.create(call);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("AI plan columns read failed", e);
    // a call that timed out may have been answered (and billed): counted; one the API refused was not
    const spent = failedCall(e, { model: PLAN_COLUMNS_MODEL, maxTokens: COLUMNS_MAX_TOKENS, requestChars: chars });
    await prisma.aiUsage.update({ where: { id: usage.id }, data: { calls: 1, ...spent.tokens, costUsd: spent.costUsd, error: msg.slice(0, 300), totalMs: Date.now() - startedAt, finishedAt: new Date() } }).catch(() => {});
    throw new UserError(planReadFailure(e instanceof Anthropic.APIError ? e.status : undefined, msg), "error");
  }
  const { tokens, costUsd } = callUsage(res.usage, res.model, PLAN_COLUMNS_MODEL);
  const answer = planColumnsAnswer(res);
  await prisma.aiUsage.update({
    where: { id: usage.id },
    data: { calls: 1, ...tokens, costUsd, totalMs: Date.now() - startedAt, finishedAt: new Date(), ...(answer ? {} : { error: res.stop_reason === "refusal" ? "declined" : "no map returned" }) },
  }).catch((e) => console.error("AI plan columns: the usage could not be saved", e));
  if (!answer) throw new UserError("The AI's answer could not be used — try again.", "error");
  const checked = checkColumnMap(kind, answer, shown);
  if ("problems" in checked) return refuse<PlanIssues>("The AI could not find every column this plan needs:", { issues: [...checked.problems, ...(answer.note ? [answer.note] : [])], layout: true });
  return { answer, view: columnMapView(kind, checked.map, top), costUsd };
}, "find the columns");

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
  return saveOf(await readFile(input), input.at, by, name, STALE_FILE, { fix, ...(fix.size ? { reason: `as the plan file ${name}` } : {}) });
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
  const file = await orderFile(t);
  if (!(file instanceof Refusal) && !t.reason) {
    const inp = await trackingInputs();
    const why = inp && reasonAsked(file, inp);
    if (why) throw new UserError(why);
  }
  return saveOf(file, at, by, "typed on the Plan Tracker", "The plan list changed since this review: here is the order checked again.", { reason: t.reason });
}, "save the order");
