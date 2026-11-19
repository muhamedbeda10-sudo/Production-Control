"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { emitEvent } from "@/lib/server/events";
import { requirePerm } from "@/lib/server/auth";
import { importPhysicalStock, type PhysicalImportResult } from "@/lib/server/physicalStock";
import { stockNumber } from "@/lib/domain/physicalStock";
import { userMessage } from "@/lib/server/errors";

// PHYSICAL MATERIAL's writes — all behind "stock.edit". The figures are the
// store's count and the system stock as the sheet carries them.

export interface PhysicalActionResult {
  ok: boolean;
  error?: string;
}

const PERM = "stock.edit";
const done = () => revalidatePath("/physical");
const text = (v: FormDataEntryValue | null) => String(v ?? "").replace(/\s+/g, " ").trim();
/** A typed column as an event's sentence names it. */
const FIELD_WORDS: Record<string, string> = { code: "code", name: "name", uom: "UOM", note: "note", physical: "physical count", system: "system stock" };

export async function importPhysicalAction(formData: FormData): Promise<PhysicalImportResult> {
  const guard = await requirePerm(PERM);
  if (guard.error) return { ok: false, error: guard.error };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose the stock sheet (Excel)." };
  try {
    const res = await importPhysicalStock(await file.arrayBuffer(), guard.user?.name ?? null, formData.get("prune") === "on");
    if (res.ok) {
      done();
      if (!res.preview) {
        await emitEvent({
          type: "physical.changed",
          subject: file.name,
          summary: `Imported the stock sheet ${file.name} — ${res.added ?? 0} new, ${res.updated ?? 0} changed${res.removed ? `, ${res.removed} removed` : ""}`,
          data: { action: "imported", file: file.name, added: res.added ?? 0, updated: res.updated ?? 0, removed: res.removed ?? 0 },
        });
      }
    }
    return res;
  } catch (e) {
    return { ok: false, error: userMessage(e, "import the stock") };
  }
}

/** One cell typed on the table — any column, the way the sheet is edited:
 *  the code, the product's name, its UOM, the two counts, or the note. */
export async function updatePhysicalCell(formData: FormData): Promise<PhysicalActionResult> {
  const guard = await requirePerm(PERM);
  if (guard.error) return { ok: false, error: guard.error };
  const id = Number(formData.get("id"));
  const field = String(formData.get("field") ?? "");
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid item." };
  const by = guard.user?.name ?? null;
  const before = await prisma.physicalStock.findUnique({ where: { id }, select: { code: true, name: true } });
  if (!before) return { ok: false, error: "That item is gone — reload the page." };
  if (field === "code") {
    const code = text(formData.get("value"));
    if (!code) return { ok: false, error: "The product code cannot be empty." };
    const clash = await prisma.physicalStock.findFirst({ where: { code: { equals: code, mode: "insensitive" }, NOT: { id } } });
    if (clash) return { ok: false, error: `${clash.code} is already on the table.` };
    await prisma.physicalStock.update({ where: { id }, data: { code, updatedBy: by } });
  } else if (field === "name") {
    await prisma.physicalStock.update({ where: { id }, data: { name: text(formData.get("value")).slice(0, 300), updatedBy: by } });
  } else if (field === "uom") {
    await prisma.physicalStock.update({ where: { id }, data: { uom: text(formData.get("value")).toUpperCase().slice(0, 20), updatedBy: by } });
  } else if (field === "note") {
    const note = text(formData.get("value")).slice(0, 500);
    await prisma.physicalStock.update({ where: { id }, data: { note: note || null, updatedBy: by } });
  } else if (field === "physical" || field === "system") {
    const n = stockNumber(formData.get("value"));
    if (n === null || n < 0) return { ok: false, error: "Enter a number of 0 or more." };
    await prisma.physicalStock.update({ where: { id }, data: { [field]: n, updatedBy: by } });
  } else return { ok: false, error: "Unknown field." };
  done();
  const value = text(formData.get("value"));
  await emitEvent({
    type: "physical.changed",
    subject: before.code,
    summary: `Set the ${FIELD_WORDS[field]} of ${before.code}${before.name ? ` (${before.name})` : ""} to ${value || "nothing"}`,
    data: { action: "edited", code: before.code, field, value },
  });
  return { ok: true };
}

export async function createPhysicalItem(formData: FormData): Promise<PhysicalActionResult> {
  const guard = await requirePerm(PERM);
  if (guard.error) return { ok: false, error: guard.error };
  const code = text(formData.get("code"));
  const name = text(formData.get("name"));
  const uom = text(formData.get("uom")).toUpperCase();
  const physical = stockNumber(formData.get("physical")) ?? 0;
  const system = stockNumber(formData.get("system")) ?? 0;
  if (!code) return { ok: false, error: "Enter the product code." };
  if (physical < 0 || system < 0) return { ok: false, error: "Stock cannot be negative." };
  const clash = await prisma.physicalStock.findFirst({ where: { code: { equals: code, mode: "insensitive" } } });
  if (clash) return { ok: false, error: `${clash.code} is already on the table — edit its row.` };
  const last = await prisma.physicalStock.aggregate({ _max: { sortOrder: true } });
  await prisma.physicalStock.create({ data: { code, name, uom, physical, system, sortOrder: (last._max.sortOrder ?? 0) + 1, updatedBy: guard.user?.name ?? null } });
  done();
  await emitEvent({
    type: "physical.changed",
    subject: code,
    summary: `Added ${code}${name ? ` (${name})` : ""} to the physical material — ${physical} counted, ${system} in the system`,
    data: { action: "added", code, physical, system },
  });
  return { ok: true };
}

export async function deletePhysicalItem(formData: FormData): Promise<PhysicalActionResult> {
  const guard = await requirePerm(PERM);
  if (guard.error) return { ok: false, error: guard.error };
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid item." };
  const gone = await prisma.physicalStock.delete({ where: { id } });
  done();
  await emitEvent({ type: "physical.changed", subject: gone.code, summary: `Deleted ${gone.code}${gone.name ? ` (${gone.name})` : ""} from the physical material`, data: { action: "deleted", code: gone.code } });
  return { ok: true };
}
