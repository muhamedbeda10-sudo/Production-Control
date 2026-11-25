"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePerm, requireAdmin, getCurrentUser, hasPerm } from "@/lib/server/auth";
import { applicableItems, ospOf, isDept, isPaintExempt, deptLabel, itemOverrides, isItem, itemApplies, ITEMS, ITEM_NAME } from "@/lib/domain/constants";
import { itemPerBox } from "@/lib/domain/meterBox";
import { lockOrder } from "@/lib/server/outputGuard";
import { readOdooLines, writeOdooTotals, type OdooTyped } from "@/lib/server/odooClosed";
import { getActiveLine } from "@/lib/server/line";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { linePermKey, qtyDecisionKeys } from "@/lib/domain/permissions";
import { orderDeletePreview, type OrderDeletePreview } from "@/lib/server/orderDelete";
import { UserError, userMessage } from "@/lib/server/errors";
import { ORDER_TEXT_KEYS, orderMoValue, orderSpecValue, orderTextValue, type OrderTextField } from "@/lib/domain/orderFields";
import { orderEditRights } from "@/lib/server/orderEditRights";
import { canEditOrder, lowerQtyWarning, orderEditRowOf, type OrderEditData, type OrderEditRecorded } from "@/lib/domain/registryView";
import { moTaken, moveOrderRecords } from "@/lib/server/orderRename";

/** Order lifecycle: close a finished order (drops out of the daily screens) or
 *  reopen it. Closing is a display/lifecycle state — the logs are untouched. */
export async function setOrderStatus(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  // one MO, or the `mos` of a merged BOM row — its head closes / reopens them all
  const mos = String(formData.get("mos") ?? formData.get("mo") ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  const status = String(formData.get("status") ?? "");
  if (mos.length === 0) return { ok: false, error: "Missing MO." };
  if (status !== "open" && status !== "closed") return { ok: false, error: "Invalid status." };
  const orders = await prisma.masterOrder.findMany({ where: { mo: { in: mos } }, select: { mo: true, line: true } });
  if (orders.length === 0) return { ok: false, error: `MO ${mos[0]} not found.` };
  // a panel order closes behind the LV key, a transformer's behind the tracker's
  for (const line of new Set(orders.map((o) => o.line))) {
    const guard = await requirePerm(linePermKey(line, "status"));
    if (guard.error) return { ok: false, error: guard.error };
  }
  const done = orders.map((o) => o.mo);
  const data = { status, closedAt: status === "closed" ? new Date() : null, autoCloseOff: false, autoClosedAt: null };
  await prisma.masterOrder.updateMany({ where: { mo: { in: done } }, data });
  for (const p of ["/tracker", "/orders", "/worklist/cut", "/trace"]) revalidatePath(p);
  return { ok: true };
}

/** The planner's answer to a qty a plan import held back: "use" writes the
 *  sheet's figure (pendingPlanQty) into the plan, "keep" leaves the old one.
 *  Either way the question is closed. `mos` may list several orders (the
 *  import screen's "use all" / "keep all"); an order with nothing pending is
 *  skipped. Needs the order's line's qty right or its import right. */
export async function decidePlanQty(formData: FormData): Promise<{ ok: boolean; error?: string; done?: number }> {
  const me = await getCurrentUser();
  if (!me) return { ok: false, error: "You are not logged in — refresh the page." };
  // an order's quantity is its line's: the line's qty key, or its import key
  const mine = new Set<string>(PRODUCT_LINES.filter((line) => qtyDecisionKeys(line).some((k) => hasPerm(me, k))));
  if (mine.size === 0) {
    return { ok: false, error: "You do not have permission to change plan quantities — ask the admin." };
  }
  const decision = String(formData.get("decision") ?? "");
  if (decision !== "use" && decision !== "keep") return { ok: false, error: "Pick use or keep." };
  const mos = String(formData.get("mos") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (mos.length === 0) return { ok: false, error: "No order picked." };
  const orders = await prisma.masterOrder.findMany({
    where: { mo: { in: mos }, pendingPlanQty: { not: null } },
    select: { mo: true, pendingPlanQty: true, line: true },
  });
  if (orders.length === 0) return { ok: false, error: "Nothing is waiting on these orders any more." };
  // each order needs the qty right or the import right of its own line
  const notMine = orders.filter((o) => !mine.has(o.line));
  if (notMine.length > 0) {
    return { ok: false, error: `You do not have permission to change the plan quantity of ${notMine.map((o) => o.mo).join(", ")} — ask the admin.` };
  }
  const clear = { pendingPlanQty: null, pendingQtyMonth: null, pendingQtyAt: null };
  await prisma.$transaction(
    orders.map((o) =>
      prisma.masterOrder.update({
        where: { mo: o.mo },
        data: decision === "use" && o.pendingPlanQty! > 0 ? { planQty: o.pendingPlanQty!, ...clear } : clear,
      })
    )
  );
  for (const p of ["/tracker", "/orders", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/trace", "/"]) revalidatePath(p);
  const used = decision === "use" ? orders.filter((o) => o.pendingPlanQty! > 0) : [];
  if (used.length > 0) {
  }
  return { ok: true, done: orders.length };
}

/** tracker.priority (lv.priority for a panel order) — flag/unflag an order
 *  as PRIORITY: it shows in a dedicated table on top of every dept worklist
 *  until its work is done. */
export async function setOrderPriority(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  // one MO, or the `mos` of a merged BOM row
  const mos = String(formData.get("mos") ?? formData.get("mo") ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  const priority = String(formData.get("priority") ?? "") === "true";
  // each order by its own line's key: a transformer's or a panel's
  const lines = mos.length > 0 ? await prisma.masterOrder.findMany({ where: { mo: { in: mos } }, select: { line: true }, distinct: ["line"] }) : [];
  for (const line of lines.length > 0 ? lines.map((o) => o.line) : [await getActiveLine()]) {
    const guard = await requirePerm(linePermKey(line, "priority"));
    if (guard.error) return { ok: false, error: guard.error };
  }
  if (mos.length === 0) return { ok: false, error: "Missing MO." };
  const res = await prisma.masterOrder.updateMany({ where: { mo: { in: mos } }, data: { priority } });
  if (res.count === 0) return { ok: false, error: `MO ${mos[0]} not found.` };
  for (const p of HOLD_PATHS) revalidatePath(p);
  return { ok: true };
}

const HOLD_PATHS = ["/tracker", "/orders", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/worklist/punching", "/worklist/bending", "/trace"];

/** tracker.status — put an order ON HOLD, or release it. A held order stays
 *  open on the tracker (tinted, with the reason), leaves every worklist
 *  queue and the ETA, and takes no record until released (holdRefusal in
 *  lib/domain/hold.ts). Its logs are untouched. Only an open order is put on
 *  hold; a release also takes the hold off one closed since, or nothing
 *  could be recorded on it again. */
export async function setOrderHold(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const mos = String(formData.get("mos") ?? formData.get("mo") ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  const hold = String(formData.get("hold") ?? "") === "true";
  const note = String(formData.get("note") ?? "").trim().slice(0, 200) || null;
  if (mos.length === 0) return { ok: false, error: "Missing MO." };
  const orders = await prisma.masterOrder.findMany({ where: { mo: { in: mos } }, select: { mo: true, status: true, line: true, holdAt: true } });
  if (orders.length === 0) return { ok: false, error: `MO ${mos[0]} not found.` };
  // each line's own key — a mixed selection needs both
  let guard: Awaited<ReturnType<typeof requirePerm>> = {};
  for (const line of [...new Set(orders.map((o) => o.line))]) {
    guard = await requirePerm(linePermKey(line, "status"));
    if (guard.error) return { ok: false, error: guard.error };
  }
  const closed = orders.filter((o) => o.status === "closed");
  if (hold && closed.length === orders.length) return { ok: false, error: "A closed order cannot be put on hold — reopen it first." };
  const touched = orders.filter((o) => (hold ? o.status === "open" : o.status === "open" || o.holdAt !== null)).map((o) => o.mo);
  await prisma.masterOrder.updateMany({
    where: { mo: { in: touched } },
    data: hold ? { holdAt: new Date(), holdNote: note, holdBy: guard.user?.name ?? null } : { holdAt: null, holdNote: null, holdBy: null },
  });
  for (const p of HOLD_PATHS) revalidatePath(p);
  return { ok: true };
}

/** tracker.push — send an order DOWN from the Plan Tracker to a dept's worklist:
 *  chosen quantity per item, each capped at the order's UNFINISHED remainder
 *  for that dept (in-house qty − dept output). Replaces any previous push of
 *  this MO to the same dept; all-zero quantities just clear it. */
export async function pushOrderToWorklist(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const guard = await requirePerm("tracker.push");
  if (guard.error) return { ok: false, error: guard.error };
  const mo = String(formData.get("mo") ?? "").trim();
  const dept = String(formData.get("dept") ?? "");
  if (!mo) return { ok: false, error: "Missing MO." };
  if (!isDept(dept)) return { ok: false, error: "Invalid department." };
  const order = await prisma.masterOrder.findUnique({ where: { mo } });
  if (!order) return { ok: false, error: `MO ${mo} not found.` };
  if (order.status !== "open") return { ok: false, error: `MO ${mo} is closed.` };
  if (order.line === "LV") return { ok: false, error: `MO ${mo} is an LV panel order — panels are not pushed to the transformer worklists.` };

  const sums = await prisma.handoverEntry.groupBy({
    by: ["item"],
    where: { mo, dept },
    _sum: { qty: true },
  });
  const done = new Map(sums.map((s) => [s.item, s._sum.qty ?? 0]));

  // applicableItems already drops N/A components and AR/MB the order's rule
  // doesn't match — only the order's real components can be pushed.
  const lines: { item: string; qty: number }[] = [];
  for (const item of applicableItems(order)) {
    const raw = String(formData.get(`qty${item}`) ?? "").trim();
    if (!raw) continue;
    const qty = Number(raw);
    if (!Number.isFinite(qty) || qty < 0) return { ok: false, error: `${item}: quantity must be a number ≥ 0.` };
    if (qty === 0) continue;
    if (dept === "Painting" && isPaintExempt(item)) return { ok: false, error: `${item} is never painted — it cannot go to the Painting worklist.` };
    const remaining = Math.max(0, order.planQty - ospOf(order, item) - (done.get(item) ?? 0));
    if (qty > remaining) {
      return { ok: false, error: `${item}: only ${remaining} pcs remain un-${dept === "Cut" ? "cut" : dept === "Welding" ? "welded" : dept === "ShotBlast" ? "blasted" : "painted"} — cannot send ${qty}.` };
    }
    lines.push({ item, qty });
  }

  await prisma.$transaction(async (tx) => {
    const gone = await tx.worklistPush.deleteMany({ where: { dept, mo } });
    if (lines.length > 0) {
      await tx.worklistPush.createMany({
        // baseDone = the dept total NOW: only output recorded AFTER the push
        // consumes the pushed quantity (work done before is never re-counted)
        data: lines.map((l) => ({ dept, bom: order.bom, mo, item: l.item, qty: l.qty, baseDone: done.get(l.item) ?? 0, createdBy: guard.user?.name ?? null })),
      });
    }
    return gone.count;
  });
  for (const p of ["/tracker", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting"]) revalidatePath(p);
  return lines.length > 0
    ? { ok: true }
    : { ok: false, error: `Nothing sent — enter a quantity for at least one item (the ${deptLabel(dept)} push was cleared).` };
}

/** ADMIN ONLY — remove a wrongly-tagged plan month from an order (the 🔁
 *  badge editor on the tracker). At least one month must remain. */
export async function removeOrderMonth(formData: FormData): Promise<{ ok: boolean; error?: string }> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const mo = String(formData.get("mo") ?? "").trim();
  const monthLabel = String(formData.get("month") ?? "").trim();
  if (!mo || !monthLabel) return { ok: false, error: "Missing MO / month." };
  const order = await prisma.masterOrder.findUnique({ where: { mo } });
  if (!order) return { ok: false, error: `MO ${mo} not found.` };
  const months = (order.months || order.source || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!months.includes(monthLabel)) return { ok: false, error: `${mo} is not tagged with ${monthLabel}.` };
  if (months.length <= 1) return { ok: false, error: "An order must keep at least one plan month." };
  await prisma.masterOrder.update({
    where: { mo },
    data: { months: months.filter((m) => m !== monthLabel).join(",") },
  });
  for (const p of ["/tracker", "/orders"]) revalidatePath(p);
  return { ok: true };
}


// ---- Deleting orders out of the registry ----

/** Count what hangs off each MO, so the delete button can say it out loud. */
export async function previewOrderDelete(formData: FormData): Promise<{ ok: boolean; error?: string; rows?: OrderDeletePreview[] }> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const mos = parseMos(formData.get("mos"));
  if (mos.length === 0) return { ok: false, error: "Pick at least one order." };
  const rows = await orderDeletePreview(mos);
  if (rows.length === 0) return { ok: false, error: "None of those MOs is in the registry." };
  return { ok: true, rows };
}

/**
 * Delete orders out of the registry — the way back from an import that brought
 * in orders that do not belong (a wrong sheet, a duplicated month, a plan that
 * was cancelled).
 *
 * It takes the registry row and the PLANNING layers keyed on that MO with it:
 * worklist date overrides, hidden lines, pushes, machine placements, run order
 * and queue notes. Those only ever described how the order was going to be
 * worked, so they are meaningless without it.
 *
 * It never touches HISTORY — daily-log entries, returns and material lines
 * all stay exactly as recorded. An order that has
 * any of that is refused unless `force` says the planner means it, and then
 * what it leaves behind is reported rather than quietly dropped.
 */
export async function deleteOrders(formData: FormData): Promise<{ ok: boolean; error?: string; deleted?: number; keptLedgerRows?: number }> {
  const guard = await requireAdmin();
  if (guard.error) return { ok: false, error: guard.error };
  const mos = parseMos(formData.get("mos"));
  if (mos.length === 0) return { ok: false, error: "Pick at least one order." };
  const force = String(formData.get("force") ?? "") === "true";

  const orders = await prisma.masterOrder.findMany({ where: { mo: { in: mos } }, select: { mo: true } });
  if (orders.length === 0) return { ok: false, error: "None of those MOs is in the registry." };
  const keys = orders.map((o) => o.mo);

  const loggedRows = await prisma.handoverEntry.count({ where: { mo: { in: keys } } });
  if (loggedRows > 0 && !force) {
    const parts = `${loggedRows} daily-log entr${loggedRows === 1 ? "y" : "ies"}`;
    return { ok: false, error: `Work is already recorded against this selection (${parts}). Tick "delete anyway" to remove the order and leave that history in place, or close the order instead.` };
  }

  await prisma.$transaction([
    prisma.worklistDateOverride.deleteMany({ where: { mo: { in: keys } } }),
    prisma.worklistLineHide.deleteMany({ where: { mo: { in: keys } } }),
    prisma.worklistPush.deleteMany({ where: { mo: { in: keys } } }),
    prisma.worklistMachine.deleteMany({ where: { mo: { in: keys } } }),
    prisma.runOrderEntry.deleteMany({ where: { mo: { in: keys } } }),
    prisma.queueNote.deleteMany({ where: { mo: { in: keys } } }),
    prisma.masterOrder.deleteMany({ where: { mo: { in: keys } } }),
  ]);

  for (const p of ["/orders", "/tracker", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/trace", "/"]) revalidatePath(p);
  return { ok: true, deleted: keys.length, keptLedgerRows: loggedRows };
}

/** The selection as it comes off the form: a CSV of MOs, deduped and capped so
 *  one click can never sweep the whole registry by accident. */
function parseMos(raw: FormDataEntryValue | null): string[] {
  const list = String(raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return [...new Set(list)].slice(0, 500);
}

const STALE_ORDER = "This order was changed by someone else meanwhile — reload and try again.";

// ---- "Edit order": the one place an order's own data is changed ----

const ORDER_PATHS = ["/orders", "/tracker", "/worklist/cut", "/worklist/welding", "/worklist/shotblast", "/worklist/painting", "/worklist/punching", "/worklist/bending", "/trace", "/closeout", "/material", "/handover", "/"];

/** The tracker's spec columns a transformer's key holder types (Fins, Colour, CRC size, SFM). */
const SPEC_KEYS = ["fins", "colorRal", "crcSize", "sfm"] as const;
/** The specs that describe the transformer, not the order: one value may be set on every MO of the BOM. */
const BOM_SPEC_KEYS = ["colorRal", "crcSize", "sfm"] as const;

const NO_EDIT_RIGHT = "You do not have permission to edit orders — ask the admin.";

/** The most recorded on the order at any one stage, in whole units (a meter
 *  box part that goes several to a box counts by the box). */
async function mostRecorded(mo: string): Promise<OrderEditRecorded | null> {
  const sums = await prisma.handoverEntry.groupBy({ by: ["item", "dept"], where: { mo }, _sum: { qty: true } });
  let top: OrderEditRecorded | null = null;
  for (const s of sums) {
    const qty = Math.round(((s._sum.qty ?? 0) / itemPerBox(s.item)) * 1000) / 1000;
    if (qty > 0 && (!top || qty > top.qty)) top = { qty, item: s.item, dept: s.dept };
  }
  return top;
}

/** One order as the edit form reads it, fresh from the database — every
 *  field, what this account may change, the components it needs, its Closed
 *  (Odoo) figures and the most recorded on it. For an admin, or whoever holds
 *  a key that opens a part of the form. */
export async function getOrderForEdit(mo: string): Promise<({ ok: true } & OrderEditData) | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page." };
  const key = String(mo ?? "").trim();
  if (!key) return { ok: false, error: "Missing MO." };
  const order = await prisma.masterOrder.findUnique({ where: { mo: key } });
  if (!order) return { ok: false, error: `MO ${key} not found.` };
  const rights = orderEditRights(user, order.line);
  if (!canEditOrder(rights)) return { ok: false, error: NO_EDIT_RIGHT };
  const needed = applicableItems(order);
  const [odoo, recorded, bomMates] = await Promise.all([
    readOdooLines(order),
    mostRecorded(order.mo),
    order.line === "LV" ? 0 : prisma.masterOrder.count({ where: { bom: order.bom, line: order.line, mo: { not: order.mo } } }),
  ]);
  return {
    ok: true,
    order: orderEditRowOf(order),
    rights,
    components: order.line === "LV" ? null : ITEMS.map((item) => ({ item, label: ITEM_NAME[item], needed: needed.includes(item), byRule: itemApplies(item, order) })),
    odoo,
    recorded,
    bomMates,
  };
}

/** The Closed (Odoo) totals the form typed: `odoo_<item>` with the figure it showed (`odooBase_<item>`). */
function readOdooTyped(formData: FormData): OdooTyped[] | { error: string } {
  const out: OdooTyped[] = [];
  for (const [k, v] of formData.entries()) {
    if (!k.startsWith("odoo_")) continue;
    const item = k.slice("odoo_".length).trim().toUpperCase();
    const raw = String(v).trim();
    if (!item || raw === "") continue;
    const total = Number(raw), base = Number(String(formData.get(`odooBase_${item}`) ?? "").trim() || NaN);
    if (!Number.isFinite(total) || total < 0) return { error: `${item}: the closed quantity must be a number, 0 or more.` };
    if (!Number.isFinite(base)) return { error: "This page is out of date — reload and try again." };
    out.push({ item, base, total });
  }
  return out;
}

/**
 * "Edit order" — the one place an order's own data is changed, on both lines:
 * the registry's fields, the Required quantity, the tracker's specs, the
 * components it needs, the MO itself, and its Closed (Odoo) quantities.
 *
 * Each part of the form is written only for whom it is open (lib/server/orderEditRights.ts):
 * an admin every field; the order-quantity key the Required quantity and a
 * transformer's specs; the components key which components it needs; the
 * Close-out key the Closed quantities. A part the account may not change keeps
 * what the order holds, whatever the form sent.
 *
 * A new MO renames the order: every record filed under the old MO moves with
 * it in the same transaction (lib/server/orderRename.ts), refused — nothing
 * written — when anything is already filed under the new one. A Required
 * quantity below what is already recorded is written only when the form says
 * the person was asked (`confirmLower`). The row's `updatedAt` as the form
 * read it guards the write; the database's audit log keeps every change
 * (the order's History).
 */
export async function editOrder(formData: FormData): Promise<{ ok: boolean; error?: string; mo?: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page." };
  const mo = String(formData.get("mo") ?? "").trim();
  if (!mo) return { ok: false, error: "Missing MO." };
  const order = await prisma.masterOrder.findUnique({ where: { mo } });
  if (!order) return { ok: false, error: `MO ${mo} not found.` };
  const rights = orderEditRights(user, order.line);
  if (!canEditOrder(rights)) return { ok: false, error: NO_EDIT_RIGHT };
  const seen = new Date(String(formData.get("updatedAt") ?? ""));
  if (Number.isNaN(seen.getTime())) return { ok: false, error: "This page is out of date — reload and try again." };
  const tr = order.line !== "LV";

  // ---- what the account may change; the rest stays as the order holds it ----
  const next = rights.all ? orderMoValue(formData.get("newMo") ?? mo) : { value: mo };
  if ("error" in next) return { ok: false, error: next.error };
  const newMo = next.value;
  const rename = newMo !== mo;

  const data: Record<string, string | number | boolean | null> = {};
  if (rights.all) {
    for (const k of ORDER_TEXT_KEYS) {
      if (!formData.has(k)) continue;
      const r = orderTextValue(k, formData.get(k));
      if ("error" in r) return { ok: false, error: r.error };
      data[k satisfies OrderTextField] = r.value;
    }
    const bom = String(formData.get("bom") ?? "").trim().toUpperCase();
    if (!bom) return { ok: false, error: "The BOM cannot be empty." };
    const ospEncloser = Number(formData.get("ospEncloser") ?? order.ospEncloser);
    if (!Number.isInteger(ospEncloser) || ospEncloser < 0) return { ok: false, error: "OSP Encloser must be a whole number ≥ 0." };
    Object.assign(data, { bom, ospEncloser, urgent: String(formData.get("urgent") ?? "") === "true" });
  }
  if (rights.all || rights.specs) {
    for (const k of SPEC_KEYS) {
      if (!formData.has(k) || (!tr && !rights.all)) continue;
      const r = k === "colorRal" ? orderTextValue(k, formData.get(k)) : orderSpecValue(k, formData.get(k));
      if ("error" in r) return { ok: false, error: r.error };
      data[k] = r.value;
    }
  }
  if (rights.qty && formData.has("planQty")) {
    const planQty = Number(formData.get("planQty"));
    if (!Number.isInteger(planQty) || planQty < 0) return { ok: false, error: "Required quantity must be a whole number, 0 or more." };
    data.planQty = planQty;
  }
  if (tr && rights.components && formData.has("components")) {
    const needed = String(formData.get("components") ?? "").split(",").map((x) => x.trim().toUpperCase()).filter(Boolean);
    if (needed.some((i) => !isItem(i))) return { ok: false, error: "Invalid component." };
    if (needed.length === 0) return { ok: false, error: "An order needs at least one component." };
    // judged by the KVA / rating as they will be saved
    Object.assign(data, itemOverrides({ kva: (data.kva as string | null | undefined) ?? order.kva, rating: (data.rating as string | null | undefined) ?? order.rating }, needed));
  }
  const odooTyped = rights.odoo ? readOdooTyped(formData) : [];
  if ("error" in odooTyped) return { ok: false, error: odooTyped.error };
  const specAll = tr && rights.specs && String(formData.get("specAll") ?? "") === "true";

  // only what really differs is written — a save that changed nothing leaves the order (and its history) alone
  const stored = order as unknown as Record<string, unknown>;
  for (const k of Object.keys(data)) if ((stored[k] ?? null) === (data[k] ?? null)) delete data[k];
  const changesOrder = rename || Object.keys(data).length > 0;
  if (!changesOrder && odooTyped.length === 0 && !specAll) return { ok: true, mo };
  if (order.updatedAt.getTime() !== seen.getTime()) return { ok: false, error: STALE_ORDER };

  // a quantity below what is already recorded is the planner's to confirm
  const planQty = typeof data.planQty === "number" ? data.planQty : order.planQty;
  if (typeof data.planQty === "number" && String(formData.get("confirmLower") ?? "") !== "true") {
    const warning = lowerQtyWarning(planQty, await mostRecorded(mo), deptLabel);
    if (warning) return { ok: false, error: `${warning} Confirm the lower quantity to save it.` };
  }

  // a case-only rename (pf01 → PF01) is the same MO everywhere it is matched
  if (rename && newMo.toUpperCase() !== mo.toUpperCase()) {
    const taken = await moTaken(newMo);
    if (taken.length > 0) return { ok: false, error: `${newMo} is already in use: ${taken.join(", ")}. Pick another MO.` };
  }

  const after = { ...order, ...data, planQty } as typeof order;
  const by = user.name ?? null;
  try {
    await prisma.$transaction(async (tx) => {
      // one save at a time on the order: two forms never judge the same Closed figure
      await lockOrder(tx, mo);
      // the Closed quantities first, under the MO the records still carry — a rename then moves them with the rest
      if (odooTyped.length > 0) await writeOdooTotals(tx, { ...after, mo }, odooTyped, by);
      if (changesOrder) {
        // only the row as it was read: someone else's save in between wins, and this one is told
        const written = await tx.masterOrder.updateMany({ where: { mo, updatedAt: seen }, data: { ...data, ...(rename ? { mo: newMo } : {}) } });
        // thrown, so the Closed quantities written just above are taken back with it
        if (written.count === 0) throw new UserError(STALE_ORDER);
        if (rename) await moveOrderRecords(tx, mo, newMo);
      }
      if (specAll) {
        // the transformer's description, the same on every MO of its BOM
        const spec = Object.fromEntries(BOM_SPEC_KEYS.map((k) => [k, after[k]]));
        const mates = await tx.masterOrder.findMany({ where: { bom: after.bom, line: order.line, mo: { not: newMo } }, select: { mo: true, colorRal: true, crcSize: true, sfm: true } });
        // only the MOs that differ are written, so the others' history stays quiet
        const differ = mates.filter((m) => BOM_SPEC_KEYS.some((k) => (m[k] ?? null) !== (after[k] ?? null))).map((m) => m.mo);
        if (differ.length > 0) await tx.masterOrder.updateMany({ where: { mo: { in: differ } }, data: spec });
      }
    }, { timeout: 30_000 });
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    return { ok: false, error: userMessage(e, rename ? "rename the order" : "save the order") };
  }
  for (const p of ORDER_PATHS) revalidatePath(p);
  return { ok: true, mo: newMo };
}
