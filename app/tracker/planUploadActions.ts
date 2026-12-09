"use server";

import * as XLSX from "xlsx";
import { revalidatePath } from "next/cache";
import { getCurrentUser, hasPerm } from "@/lib/server/auth";
import { linePermKey } from "@/lib/domain/permissions";
import { reviewTxPlan, saveTxPlan, trackingInputs, type TxPlanReview } from "@/lib/server/tracking";
import { gridOf } from "@/lib/server/planImport";
import { PLAN_IMPORT_MAX_BYTES } from "@/lib/domain/planImport";
import { userMessage } from "@/lib/server/errors";
import { monthOfName, orderOf, planMonthsOf, readTxPlanSheet, typedOrderFile, type TxPlanFile, type TypedOrder } from "@/lib/tracking/planUpload";

// "Upload plan" on the Plan Tracker (Beda 09-12 18:01, D219): the TX monthly plan file is read, compared with the
// plan list and reviewed (new orders, changed quantities, orders whose figures move) before anything is written;
// Confirm writes it. The same file is read again on Confirm and refused if the list changed in between.

export type PlanUploadResult = { ok: true; review: TxPlanReview } | { ok: false; error: string; issues?: string[] };

async function readFile(fd: FormData): Promise<{ file: TxPlanFile; name: string } | { error: string; issues?: string[] }> {
  const user = await getCurrentUser();
  if (!user) return { error: "You are not logged in — refresh the page." };
  if (!hasPerm(user, linePermKey("TR", "import"))) return { error: "Uploading the transformer plan is not among your rights — ask the admin." };
  const f = fd.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose the plan's Excel file." };
  if (f.size > PLAN_IMPORT_MAX_BYTES) return { error: "The file is larger than 4 MB." };
  let book: XLSX.WorkBook;
  try {
    book = XLSX.read(new Uint8Array(await f.arrayBuffer()), { cellDates: false });
  } catch {
    return { error: "Could not read the file — make sure it is an Excel file." };
  }
  // the sheet of the file name's month, else the one sheet named after a month (MM-YYYY), else the only sheet
  const named = book.SheetNames.filter((n) => monthOfName(n)), want = monthOfName(f.name);
  if (!book.SheetNames.length) return { error: "The file has no sheet." };
  const sheet = named.find((n) => monthOfName(n) === want) ?? (named.length === 1 ? named[0] : book.SheetNames.length === 1 ? book.SheetNames[0] : null);
  if (!sheet) return { error: `The file has ${named.length > 1 ? "several month sheets" : "several sheets"} (${book.SheetNames.join(", ")}): name the file after its month (MM-YYYY) or keep one sheet.` };
  const grid = gridOf(book.Sheets[sheet]); // from A1, so row 3 is the sheet's row 3
  const file = readTxPlanSheet(grid, sheet, f.name);
  if (file.issues.length) return { error: "The file cannot go in as it is:", issues: file.issues };
  return { file, name: f.name };
}

/** Read the file and compare it with the list: nothing is written. */
export async function reviewPlanUpload(fd: FormData): Promise<PlanUploadResult> {
  try {
    const got = await readFile(fd);
    if ("error" in got) return { ok: false, error: got.error, issues: got.issues };
    const review = await reviewTxPlan(got.file);
    if (!review) return { ok: false, error: "The plan list is not loaded yet — try again in a minute." };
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
    const user = await getCurrentUser();
    const at = Number(fd.get("at"));
    const res = await saveTxPlan(got.file, at, { id: user?.id ?? null, name: user?.name ?? user?.email ?? null }, got.name.slice(0, 300));
    if ("stale" in res) return { ok: false, stale: true, error: "The plan list changed since this review (a paper or another upload): here is the file reviewed again." };
    for (const p of ["/tracker", "/dashboard", "/"]) revalidatePath(p);
    return { ok: true, ...res };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the plan") };
  }
}

// ---------- one order by hand (Beda 09-12 18:01: plans uploaded AND added / edited by hand) ----------

async function mayEdit(): Promise<{ id: number; name: string | null } | null> {
  const user = await getCurrentUser();
  return user && hasPerm(user, linePermKey("TR", "import")) ? { id: user.id, name: user.name ?? user.email ?? null } : null;
}

/** The form's start: the months an order can go into, and an order of the list when its MO is typed. */
export async function orderForm(mo: string | null): Promise<{ months: string[]; order: TypedOrder | null } | null> {
  if (!(await mayEdit())) return null;
  const inp = await trackingInputs();
  if (!inp) return null;
  return { months: planMonthsOf(inp.plans.TX), order: typeof mo === "string" && mo.trim() ? orderOf(inp.plans.TX, mo) : null };
}

/** The typed order as a file of one line; an order of the list is taken from the list, its quantity and remark typed. */
async function orderFile(o: TypedOrder) {
  const inp = await trackingInputs();
  return inp ? typedOrderFile(o, typeof o?.mo === "string" ? orderOf(inp.plans.TX, o.mo) : null) : null;
}

/** Review one order: the same review as a file of one line. */
export async function reviewOrder(o: TypedOrder): Promise<PlanUploadResult> {
  try {
    if (!(await mayEdit())) return { ok: false, error: "Changing the transformer plan is not among your rights — ask the admin." };
    const file = await orderFile(o);
    if (!file) return { ok: false, error: "The plan list is not loaded yet — try again in a minute." };
    if (file.issues.length) return { ok: false, error: "Fix these first:", issues: file.issues };
    const review = await reviewTxPlan(file);
    return review ? { ok: true, review } : { ok: false, error: "The plan list is not loaded yet — try again in a minute." };
  } catch (e) {
    return { ok: false, error: userMessage(e, "check the order") };
  }
}

/** Confirm one order. */
export async function confirmOrder(o: TypedOrder, at: number): Promise<{ ok: true; added: number; changed: number } | { ok: false; error: string; stale?: true }> {
  try {
    const by = await mayEdit();
    if (!by) return { ok: false, error: "Changing the transformer plan is not among your rights — ask the admin." };
    const file = await orderFile(o);
    if (!file) return { ok: false, error: "The plan list is not loaded yet — try again in a minute." };
    if (file.issues.length) return { ok: false, error: file.issues.join("; ") };
    const res = await saveTxPlan(file, Number(at), by, "typed on the Plan Tracker");
    if ("stale" in res) return { ok: false, stale: true, error: "The plan list changed since this review: here is the order checked again." };
    for (const p of ["/tracker", "/dashboard", "/"]) revalidatePath(p);
    return { ok: true, ...res };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the order") };
  }
}
