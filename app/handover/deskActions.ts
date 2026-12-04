"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/server/auth";
import { parseISODate } from "@/lib/domain/dates";
import { userMessage } from "@/lib/server/errors";
import { addOrder, closeOrder, setOrderDue, deleteDeskLine, recordDeskLine, setOpening, setOpeningPart, type DeskSaved } from "@/lib/server/productionDesk";
import { DESK_PRODUCTS, OPENING_STAGES, readDeskInput, spreadText, type DeskProduct, type DeskStage, type OpeningStage } from "@/lib/domain/productionDesk";

// The production desk and the opening balance (Daily log → Record / Opening).
// The owner records the whole plant himself for go-live, so both are an
// admin's (Beda, 04-12).

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const fail = (e: unknown, what: string): { ok: false; error: string } => ({ ok: false, error: userMessage(e, what) });

function refresh() {
  revalidatePath("/handover/desk");
  revalidatePath("/handover/opening");
}

const isoOk = (s: string) => parseISODate(s) !== null;

/** Save one desk line and spread it over its BOM's open orders. */
export async function saveDeskLine(fd: FormData): Promise<Result<{ saved: DeskSaved; text: string }>> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const input = readDeskInput(Object.fromEntries(fd.entries()));
  if (typeof input === "string") return { ok: false, error: input };
  try {
    const saved = await recordDeskLine(input, guard.user!.name);
    refresh();
    return { ok: true, saved, text: spreadText(saved) };
  } catch (e) {
    return fail(e, "save the line");
  }
}

export async function removeDeskLine(fd: FormData): Promise<Result> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const id = Number(fd.get("id"));
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Which line?" };
  try {
    await deleteDeskLine(id);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, "delete the line");
  }
}

/** Save an order's opening balance: units done at each stage. */
export async function saveOpening(fd: FormData): Promise<Result> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const mo = String(fd.get("mo") ?? "").trim();
  const dateISO = String(fd.get("date") ?? "");
  if (!mo) return { ok: false, error: "Which order?" };
  if (!isoOk(dateISO)) return { ok: false, error: "Pick the day the balance is for." };
  const units: Partial<Record<OpeningStage, number>> = {};
  for (const s of OPENING_STAGES) {
    const v = fd.get(s);
    if (v === null) continue;
    const t = String(v).trim();
    units[s] = t === "" ? 0 : Number(t);
  }
  try {
    await setOpening(mo, dateISO, units, guard.user!.name);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, "save the opening balance");
  }
}

/** Set an order's due date, or close an order that is not open on the floor. */
export async function editOpeningOrder(fd: FormData): Promise<Result> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const mo = String(fd.get("mo") ?? "").trim();
  if (!mo) return { ok: false, error: "Which order?" };
  try {
    if (fd.get("close") === "1") await closeOrder(mo);
    else {
      const due = String(fd.get("due") ?? "").trim();
      if (due && !isoOk(due)) return { ok: false, error: "The due date is not a date." };
      await setOrderDue(mo, due || null);
    }
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, "change the order");
  }
}

/** Save the pieces of one part an order had done at a stage on the opening day. */
export async function saveOpeningPart(fd: FormData): Promise<Result> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const dateISO = String(fd.get("date") ?? "");
  if (!isoOk(dateISO)) return { ok: false, error: "Pick the day the balance is for." };
  const qtyRaw = String(fd.get("qty") ?? "").trim();
  try {
    await setOpeningPart(String(fd.get("mo") ?? "").trim(), dateISO, String(fd.get("stage") ?? "") as DeskStage, String(fd.get("part") ?? "").slice(0, 120), qtyRaw === "" ? 0 : Number(qtyRaw), guard.user!.name);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, "save the part");
  }
}

/** Add an open order the app does not have yet. */
export async function addOpeningOrder(fd: FormData): Promise<Result> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const s = (k: string, max = 80) => String(fd.get(k) ?? "").trim().slice(0, max);
  const product = s("product").toUpperCase() as DeskProduct;
  const mo = s("mo");
  const bom = s("bom").toUpperCase();
  const planQty = Number(s("planQty"));
  const dueISO = s("due") || null;
  if (!DESK_PRODUCTS.includes(product)) return { ok: false, error: "Pick the product." };
  if (!mo) return { ok: false, error: "Type the MO." };
  if (!bom) return { ok: false, error: "Type the BOM." };
  if (!Number.isInteger(planQty) || planQty <= 0) return { ok: false, error: "Plan qty is a whole number above 0." };
  if (dueISO && !isoOk(dueISO)) return { ok: false, error: "The due date is not a date." };
  try {
    await addOrder({ product, soi: s("soi") || null, mo, bom, name: s("name", 200) || null, planQty, dueISO });
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e, "add the order");
  }
}
