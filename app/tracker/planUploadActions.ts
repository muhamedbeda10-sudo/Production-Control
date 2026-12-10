"use server";

import type * as XLSX from "xlsx";
import { revalidatePath } from "next/cache";
import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { linePermKey } from "@/lib/domain/permissions";
import { reviewTxPlan, saveTxPlan, trackingInputs, type PlanFile, type TxPlanReview } from "@/lib/server/tracking";
import { gridOf } from "@/lib/server/planImport";
import { WorkbookRefused, readWorkbook } from "@/lib/server/workbook";
import { PLAN_IMPORT_MAX_BYTES } from "@/lib/domain/planImport";
import { userMessage } from "@/lib/server/errors";
import { monthOfName, orderOf, planMonthsOf, readTxPlanSheet, typedOrderFile, type TypedOrder } from "@/lib/tracking/planUpload";
import { boxOrderOf, boxPlanMonthsOf, readBoxPlanSheet, typedBoxOrderFile, type BoxLine, type TypedBoxOrder } from "@/lib/tracking/boxPlanUpload";

// "Plan orders" on the Plan Tracker (Beda 09-12 18:01, D219; LV / MB #243): a monthly plan file — the transformers'
// (TX), the LV panels' (Sub-Station) or the meter boxes' — is read, compared with its plan list and reviewed (new
// orders, changed quantities, orders whose figures move) before anything is written; Confirm writes it. The same file
// is read again on Confirm and refused if the list changed in between. One order by hand goes the same way.

export type PlanKind = "TX" | BoxLine;
const KINDS: readonly PlanKind[] = ["TX", "LV", "MB"];
const kindOf = (v: unknown): PlanKind | null => (KINDS as readonly unknown[]).includes(v) ? (v as PlanKind) : null;
/** The right to change a plan: the transformers' plans.import, the panels' lv.plans, the meter boxes' mb.plans. */
const permOf = (k: PlanKind) => linePermKey(k === "TX" ? "TR" : k, "import");
const NAME: Record<PlanKind, string> = { TX: "transformer", LV: "LV panel", MB: "meter box" };

const noRight = (k: PlanKind) => `Changing the ${NAME[k]} plan is not among your rights — ask the admin.`;
const NOT_LOADED = "The plan list is not loaded yet — try again in a minute.";
const refresh = () => { for (const p of ["/tracker", "/dashboard", "/"]) revalidatePath(p); };

/** The signed-in user when they may change the plan (file or one order). */
type Editor = { id: number; name: string | null };
async function mayEdit(k: PlanKind): Promise<Editor | null> {
  const user = await getCurrentUser();
  return user && hasPerm(user, permOf(k)) ? { id: user.id, name: user.name ?? user.email ?? null } : null;
}

export type PlanUploadResult = { ok: true; review: TxPlanReview } | { ok: false; error: string; issues?: string[] };

async function readFile(fd: FormData): Promise<{ file: PlanFile; name: string; by: Editor } | { error: string; issues?: string[] }> {
  if (!(await getCurrentUser())) return { error: "You are not logged in — refresh the page." };
  const kind = kindOf(fd.get("plan") ?? "TX");
  if (!kind) return { error: "Pick the plan." };
  const by = await mayEdit(kind);
  if (!by) return { error: noRight(kind) };
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose the plan's Excel file." };
  if (f.size > PLAN_IMPORT_MAX_BYTES) return { error: "The file is larger than 4 MB." };
  let book: XLSX.WorkBook;
  try {
    book = await readWorkbook(await f.arrayBuffer(), { cellDates: false });
  } catch (e) {
    return { error: e instanceof WorkbookRefused ? e.message : "Could not read the file — make sure it is an Excel file." };
  }
  // the sheet of the file name's month, else the one sheet named after a month (MM-YYYY), else the only sheet
  const named = book.SheetNames.filter((n) => monthOfName(n)), want = monthOfName(f.name);
  if (!book.SheetNames.length) return { error: "The file has no sheet." };
  const sheet = named.find((n) => monthOfName(n) === want) ?? (named.length === 1 ? named[0] : book.SheetNames.length === 1 ? book.SheetNames[0] : null);
  if (!sheet) return { error: `The file has ${named.length > 1 ? "several month sheets" : "several sheets"} (${book.SheetNames.join(", ")}): name the file after its month (MM-YYYY) or keep one sheet.` };
  const grid = gridOf(book.Sheets[sheet]); // from A1, so row 3 is the sheet's row 3
  const file = kind === "TX" ? readTxPlanSheet(grid, sheet, f.name) : readBoxPlanSheet(kind, grid, sheet, f.name);
  if (file.issues.length) return { error: "The file cannot go in as it is:", issues: file.issues };
  return { file, name: f.name, by };
}

/** Read the file and compare it with the list: nothing is written. */
export async function reviewPlanUpload(fd: FormData): Promise<PlanUploadResult> {
  try {
    const got = await readFile(fd);
    if ("error" in got) return { ok: false, error: got.error, issues: got.issues };
    const review = await reviewTxPlan(got.file);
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
    const res = await saveTxPlan(got.file, Number(fd.get("at")), got.by, got.name.slice(0, 300));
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

/** The form's start: the months an order can go into, and an order of the list when its MO is typed. */
export async function orderForm(plan: PlanKind, mo: string | null): Promise<{ months: string[]; order: TypedOrder | TypedBoxOrder | null } | null> {
  const k = kindOf(plan);
  if (!k || !(await mayEdit(k))) return null;
  const inp = await trackingInputs();
  if (!inp) return null;
  const typed = typeof mo === "string" && mo.trim() ? mo : null;
  if (k === "TX") return { months: planMonthsOf(inp.plans.TX), order: typed ? orderOf(inp.plans.TX, typed) : null };
  return { months: boxPlanMonthsOf(k, inp.plans[k]), order: typed ? boxOrderOf(k, inp.plans[k], typed) : null };
}

/** The typed order as a file of one line; an order of the list is taken from the list, its quantity (and a TX one's
 *  remark) typed. */
async function orderFile(t: AnyTypedOrder): Promise<PlanFile | null> {
  const inp = await trackingInputs();
  if (!inp) return null;
  const mo = typeof t.order?.mo === "string" ? t.order.mo : "";
  if (t.plan === "TX") return typedOrderFile(t.order, mo ? orderOf(inp.plans.TX, mo) : null, planMonthsOf(inp.plans.TX));
  return typedBoxOrderFile(t.plan, t.order, mo ? boxOrderOf(t.plan, inp.plans[t.plan], mo) : null, boxPlanMonthsOf(t.plan, inp.plans[t.plan]));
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
    const review = await reviewTxPlan(file);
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
    const res = await saveTxPlan(file, Number(at), by, "typed on the Plan Tracker");
    if ("stale" in res) return { ok: false, stale: true, error: "The plan list changed since this review: here is the order checked again." };
    refresh();
    return { ok: true, ...res };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the order") };
  }
}
