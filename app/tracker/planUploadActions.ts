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
  type ColumnMap, type PlanColumnsAnswer, type PlanColumnsKind,
} from "@/lib/domain/planColumns";
import type { User } from "@prisma/client";
import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { planPermKey } from "@/lib/domain/permissions";
import { reviewPlanFile, savePlanFile, trackingInputs, type PlanFile, type PlanReview } from "@/lib/server/tracking";
import { WorkbookRefused, gridOf, readWorkbook, type Book } from "@/lib/server/workbook";
import { PLAN_IMPORT_MAX_BYTES, planReadFailure } from "@/lib/domain/planImport";
import { userMessage } from "@/lib/server/errors";
import { monthOfName, orderMonthsOf, orderOf, planMonthsOf, readTxPlanSheet, typedOrderFile, type TypedOrder } from "@/lib/tracking/planUpload";
import { boxOrderMonthsOf, boxOrderOf, boxPlanMonthsOf, readBoxPlanSheet, typedBoxOrderFile, type BoxLine, type TypedBoxOrder } from "@/lib/tracking/boxPlanUpload";

// "Plan orders" on the Plan Tracker (Beda 09-12 18:01, D219; LV / MB #243): a monthly plan file — the transformers'
// (TX), the LV panels' (Sub-Station) or the meter boxes' — is read, compared with its plan list and reviewed (new
// orders, changed quantities, orders whose figures move) before anything is written; Confirm writes it. The same file
// is read again on Confirm and refused if the list changed in between. One order by hand goes the same way.

export type PlanKind = PlanColumnsKind;
const KINDS: readonly PlanKind[] = ["TX", "LV", "MB"];
const kindOf = (v: unknown): PlanKind | null => (KINDS as readonly unknown[]).includes(v) ? (v as PlanKind) : null;
const NAME: Record<PlanKind, string> = { TX: "transformer", LV: "LV panel", MB: "meter box" };

const noRight = (k: PlanKind) => `Changing the ${NAME[k]} plan is not among your rights — ask the admin.`;
const NOT_LOADED = "The plan list is not loaded yet — try again in a minute.";
/** Room for the column map's JSON answer. */
const COLUMNS_MAX_TOKENS = 1_000;
const refresh = () => { for (const p of ["/tracker", "/dashboard", "/"]) revalidatePath(p); };

/** The signed-in user when they may change the plan (file or one order). */
type Editor = { id: number; name: string | null };
const editorOf = (user: User, k: PlanKind): Editor | null => (hasPerm(user, planPermKey(k)) ? { id: user.id, name: user.name ?? user.email ?? null } : null);
async function mayEdit(k: PlanKind): Promise<Editor | null> {
  const user = await getCurrentUser();
  return user && editorOf(user, k);
}

export type PlanUploadResult = { ok: true; review: PlanReview } | { ok: false; error: string; issues?: string[]; layout?: true };

/** The plan file's sheet: the sheet of the file name's month, else the one sheet named after a month (MM-YYYY), else
 *  the only sheet — read from A1, so row 3 is the sheet's row 3. */
type Sheet = { kind: PlanKind; user: User; by: Editor; name: string; sheet: string; grid: unknown[][] };
async function sheetOf(fd: FormData): Promise<Sheet | { error: string; issues?: string[] }> {
  const user = await getCurrentUser();
  if (!user) return { error: "You are not logged in — refresh the page." };
  const kind = kindOf(fd.get("plan") ?? "TX");
  if (!kind) return { error: "Pick the plan." };
  const by = editorOf(user, kind);
  if (!by) return { error: noRight(kind) };
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose the plan's Excel file." };
  if (f.size > PLAN_IMPORT_MAX_BYTES) return { error: "The file is larger than 4 MB." };
  let book: Book;
  try {
    book = await readWorkbook(await f.arrayBuffer());
  } catch (e) {
    return { error: e instanceof WorkbookRefused ? e.message : "Could not read the file — make sure it is an Excel file." };
  }
  const named = book.names.filter((n) => monthOfName(n)), want = monthOfName(f.name);
  if (!book.names.length) return { error: "The file has no sheet." };
  const sheet = named.find((n) => monthOfName(n) === want) ?? (named.length === 1 ? named[0] : book.names.length === 1 ? book.names[0] : null);
  if (!sheet) return { error: `The file has ${named.length > 1 ? "several month sheets" : "several sheets"} (${book.names.join(", ")}): name the file after its month (MM-YYYY) or keep one sheet.` };
  return { kind, user, by, name: f.name, sheet, grid: gridOf(book, sheet) };
}

/** The file read into plan rows: by the reader's own columns, or by the column map the person took from the AI
 *  (`columns`, checked again here). `layout` = refused for its layout, so the AI may be asked for the columns. */
async function readFile(fd: FormData): Promise<{ file: PlanFile; name: string; by: Editor } | { error: string; issues?: string[]; layout?: true }> {
  const got = await sheetOf(fd);
  if ("error" in got) return got;
  const { kind, grid, sheet, name } = got;
  let map: ColumnMap | undefined;
  const raw = fd.get("columns");
  if (typeof raw === "string" && raw) {
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return { error: "The column map could not be read — ask the AI again." }; }
    const checked = checkColumnMap(kind, parsed, shownOf(grid));
    if ("problems" in checked) return { error: "The column map does not fit this file:", issues: checked.problems };
    map = checked.map;
  }
  const file = kind === "TX" ? readTxPlanSheet(grid, sheet, name, map) : readBoxPlanSheet(kind, grid, sheet, name, map);
  if (map) file.issues.push(...oddMos(kind, file.lines.map((l) => String(l[ENG.PLAN[kind].mo]))));
  if (file.issues.length) return { error: "The file cannot go in as it is:", issues: file.issues, layout: file.layout };
  return { file, name, by: got.by };
}

export type PlanColumnsResult =
  | { ok: true; answer: PlanColumnsAnswer; view: ReturnType<typeof columnMapView>; costUsd: number }
  | { ok: false; error: string; issues?: string[] };

/** The AI finds the columns of a plan file whose layout changed (#248, ADR 0028): it is shown the sheet's top rows
 *  and says which column holds each field; the map is checked and shown, and the person reviews the file with it.
 *  No figure is read by the AI. The assistant's access and caps hold, and the read is counted (AiUsage). */
export async function findPlanColumns(fd: FormData): Promise<PlanColumnsResult> {
  try {
    // the cheap refusals before the file is opened
    if (!(await aiImportsOn(await getCurrentUser()))) return { ok: false, error: AI_FILES_OFF };
    const apiKey = apiKeyOf();
    if (!apiKey) return { ok: false, error: "The server has no Claude API key — ask the admin." };
    const got = await sheetOf(fd);
    if ("error" in got) return { ok: false, ...got };
    const { kind, user, sheet, name } = got;
    const status = await aiStatusFor(user);
    if (!status.ok) return { ok: false, error: AI_DENY_TEXT[status.reason!] };
    // only the rows the AI sees are kept through the call
    const top = got.grid.slice(0, PLAN_COLUMNS_ROWS), shown = shownOf(top);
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
    if ("busy" in place) return { ok: false, error: READ_BUSY_TEXT };
    if ("deny" in place) return { ok: false, error: AI_DENY_TEXT[place.deny] };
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
      return { ok: false, error: planReadFailure(e instanceof Anthropic.APIError ? e.status : undefined, msg) };
    }
    const { tokens, costUsd } = callUsage(res.usage, res.model, PLAN_COLUMNS_MODEL);
    const answer = planColumnsAnswer(res);
    await prisma.aiUsage.update({
      where: { id: usage.id },
      data: { calls: 1, ...tokens, costUsd, totalMs: Date.now() - startedAt, finishedAt: new Date(), ...(answer ? {} : { error: res.stop_reason === "refusal" ? "declined" : "no map returned" }) },
    }).catch((e) => console.error("AI plan columns: the usage could not be saved", e));
    if (!answer) return { ok: false, error: "The AI's answer could not be used — try again." };
    const checked = checkColumnMap(kind, answer, shown);
    if ("problems" in checked) return { ok: false, error: "The AI could not find every column this plan needs:", issues: [...checked.problems, ...(answer.note ? [answer.note] : [])] };
    return { ok: true, answer, view: columnMapView(kind, checked.map, top), costUsd };
  } catch (e) {
    return { ok: false, error: userMessage(e, "find the columns") };
  }
}

/** Read the file and compare it with the list: nothing is written. */
export async function reviewPlanUpload(fd: FormData): Promise<PlanUploadResult> {
  try {
    const got = await readFile(fd);
    if ("error" in got) return { ok: false, error: got.error, issues: got.issues, layout: got.layout };
    const review = await reviewPlanFile(got.file);
    if (!review) return { ok: false, error: NOT_LOADED };
    return { ok: true, review };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read the plan") };
  }
}

/** Confirm: the reviewed file into the plan list. */
export async function confirmPlanUpload(fd: FormData): Promise<{ ok: true; added: number; changed: number } | { ok: false; error: string; stale?: true }> {
  try {
    const got = await readFile(fd);
    if ("error" in got) return { ok: false, error: [got.error, ...(got.issues ?? [])].join(" ") };
    const res = await savePlanFile(got.file, Number(fd.get("at")), got.by, got.name.slice(0, 300));
    if ("stale" in res) return { ok: false, stale: true, error: "The plan list changed since this review (a paper or another upload): here is the file reviewed again." };
    refresh();
    return { ok: true, ...res };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the plan") };
  }
}

// ---------- one order by hand (Beda 09-12 18:01: plans uploaded AND added / edited by hand) ----------

/** One typed order of a plan: the transformers' form, or the panels' / meter boxes'. */
export type AnyTypedOrder = { plan: "TX"; order: TypedOrder } | { plan: BoxLine; order: TypedBoxOrder };

/** The form's start: the months an order can go into, and an order of the list when its MO is typed: its row of
 *  `month` (else its first), with every month it sits in (`orderMonths`: two or more = the person picks which, REC-7). */
export async function orderForm(plan: PlanKind, mo: string | null, month?: string | null): Promise<{ months: string[]; order: TypedOrder | TypedBoxOrder | null; orderMonths: string[] } | null> {
  const k = kindOf(plan);
  if (!k || !(await mayEdit(k))) return null;
  const inp = await trackingInputs();
  if (!inp) return null;
  const typed = typeof mo === "string" && mo.trim() ? mo : null;
  const m = typeof month === "string" && month ? month : undefined;
  if (k === "TX") return { months: planMonthsOf(inp.plans.TX), order: typed ? orderOf(inp.plans.TX, typed, m) : null, orderMonths: typed ? orderMonthsOf(inp.plans.TX, typed) : [] };
  return { months: boxPlanMonthsOf(k, inp.plans[k]), order: typed ? boxOrderOf(k, inp.plans[k], typed, m) : null, orderMonths: typed ? boxOrderMonthsOf(k, inp.plans[k], typed) : [] };
}

/** The typed order as a file of one line; an order of the list is taken from the list (its row of the month typed:
 *  an MO in two months changes the month picked, REC-7), its quantity (and a TX one's remark) typed. */
async function orderFile(t: AnyTypedOrder): Promise<PlanFile | null> {
  const inp = await trackingInputs();
  if (!inp) return null;
  const mo = typeof t.order?.mo === "string" ? t.order.mo : "";
  const month = typeof t.order?.month === "string" && t.order.month ? t.order.month : undefined;
  if (t.plan === "TX") return typedOrderFile(t.order, mo ? orderOf(inp.plans.TX, mo, month) : null, planMonthsOf(inp.plans.TX));
  return typedBoxOrderFile(t.plan, t.order, mo ? boxOrderOf(t.plan, inp.plans[t.plan], mo, month) : null, boxPlanMonthsOf(t.plan, inp.plans[t.plan]));
}

/** Review one order: the same review as a file of one line. */
export async function reviewOrder(t: AnyTypedOrder): Promise<PlanUploadResult> {
  try {
    const k = kindOf(t?.plan);
    if (!k) return { ok: false, error: "Pick the plan." };
    if (!(await mayEdit(k))) return { ok: false, error: noRight(k) };
    const file = await orderFile(t);
    if (!file) return { ok: false, error: NOT_LOADED };
    if (file.issues.length) return { ok: false, error: "Fix these first:", issues: file.issues };
    const review = await reviewPlanFile(file);
    return review ? { ok: true, review } : { ok: false, error: NOT_LOADED };
  } catch (e) {
    return { ok: false, error: userMessage(e, "check the order") };
  }
}

/** Confirm one order. */
export async function confirmOrder(t: AnyTypedOrder, at: number): Promise<{ ok: true; added: number; changed: number } | { ok: false; error: string; stale?: true }> {
  try {
    const k = kindOf(t?.plan);
    if (!k) return { ok: false, error: "Pick the plan." };
    const by = await mayEdit(k);
    if (!by) return { ok: false, error: noRight(k) };
    const file = await orderFile(t);
    if (!file) return { ok: false, error: NOT_LOADED };
    if (file.issues.length) return { ok: false, error: file.issues.join("; ") };
    const res = await savePlanFile(file, Number(at), by, "typed on the Plan Tracker");
    if ("stale" in res) return { ok: false, stale: true, error: "The plan list changed since this review: here is the order checked again." };
    refresh();
    return { ok: true, ...res };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the order") };
  }
}
