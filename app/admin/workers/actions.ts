"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePerm } from "@/lib/server/auth";
import { serializeWorkerDepts } from "@/lib/server/workers";
import { snapshotHeadcount } from "@/lib/server/consumableHeadcount";
import { normalizeEmpId } from "@/lib/domain/workerSections";
import { parseISODate } from "@/lib/domain/dates";
import { SHIFT_CODES, isShiftCode, type ShiftCode } from "@/lib/domain/shifts";
import { isUniqueViolation, uniqueViolationTarget, userMessage } from "@/lib/server/errors";

// The shop-floor workers list: who is counted on the shift log and handed
// consumables. Deactivating is the way to retire someone — deleting is only
// offered while nothing of theirs exists yet, so a record never loses the
// name of the person on it.

export interface WorkerActionResult {
  ok: boolean;
  error?: string;
}

const PATHS = ["/admin/workers", "/worklist/welding", "/worklist/painting", "/shifts"];

/** After a change to who is on the list (or in which section): the pages
 *  that offer workers, and this month's headcount the consumables'
 *  per-worker limits are multiplied by. A vacation does not change it — the count is the staff, not who came in. */
async function afterListChange() {
  await snapshotHeadcount();
  revalidateWorkers();
}

function revalidateWorkers() {
  for (const p of PATHS) revalidatePath(p);
}

/** Which unique column a save hit when two saves passed the checks above at
 *  once (Prisma P2002): the ID, or the name. Null for any other error. */
function duplicateField(e: unknown): "empId" | "name" | null {
  if (!isUniqueViolation(e)) return null;
  return uniqueViolationTarget(e).some((col) => col.includes("empId")) ? "empId" : "name";
}

const UNKNOWN_SHIFT = "Pick the usual shift: Day or Night.";

/** The form's usual shift: undefined when it was not sent (a form from
 *  before the field, the assistant's older undo) — a new worker then takes
 *  the list's default and an edited one keeps his own; null when it is not a shift. */
function readUsualShift(formData: FormData): ShiftCode | undefined | null {
  const raw = String(formData.get("usualShift") ?? "").trim();
  return raw === "" ? undefined : isShiftCode(raw) ? raw : null;
}

function readForm(formData: FormData) {
  return {
    empId: normalizeEmpId(String(formData.get("empId") ?? "")),
    name: String(formData.get("name") ?? "").trim(),
    jobTitle: String(formData.get("jobTitle") ?? "").trim(),
    stamp: String(formData.get("stamp") ?? "").trim().toUpperCase(),
    depts: serializeWorkerDepts(formData.getAll("depts").map(String)),
    // blank = at work; a day = away until then, inclusive
    vacationUntil: parseISODate(String(formData.get("vacationUntil") ?? "")),
    usualShift: readUsualShift(formData),
  };
}

export async function createWorker(formData: FormData): Promise<WorkerActionResult> {
  const guard = await requirePerm("workers.manage");
  if (guard.error) return { ok: false, error: guard.error };

  const { empId, name, jobTitle, stamp, depts, vacationUntil, usualShift } = readForm(formData);
  if (!empId) return { ok: false, error: "Enter the worker's ID — it is what the shop floor types." };
  if (!name) return { ok: false, error: "Enter the worker's name." };
  if (!depts) return { ok: false, error: "Pick at least one section they work in." };
  if (usualShift === null) return { ok: false, error: UNKNOWN_SHIFT };
  if (await prisma.worker.findUnique({ where: { empId } })) {
    return { ok: false, error: `ID ${empId} is already taken by another worker.` };
  }
  if (await prisma.worker.findUnique({ where: { name } })) {
    return { ok: false, error: "A worker with this name already exists." };
  }

  try {
    await prisma.worker.create({
      data: { empId, name, jobTitle: jobTitle || null, stamp: stamp || null, depts, vacationUntil, usualShift },
    });
  } catch (e) {
    const dup = duplicateField(e);
    if (dup === "empId") return { ok: false, error: `ID ${empId} is already taken by another worker.` };
    if (dup === "name") return { ok: false, error: "A worker with this name already exists." };
    return { ok: false, error: userMessage(e, "add the worker") };
  }
  await afterListChange();
  return { ok: true };
}

export async function updateWorker(formData: FormData): Promise<WorkerActionResult> {
  const guard = await requirePerm("workers.manage");
  if (guard.error) return { ok: false, error: guard.error };

  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid worker." };
  const { empId, name, jobTitle, stamp, depts, vacationUntil, usualShift } = readForm(formData);
  if (!empId) return { ok: false, error: "Enter the worker's ID — it is what the shop floor types." };
  if (!name) return { ok: false, error: "Enter the worker's name." };
  if (!depts) return { ok: false, error: "Pick at least one section they work in." };
  if (usualShift === null) return { ok: false, error: UNKNOWN_SHIFT };

  const idClash = await prisma.worker.findUnique({ where: { empId } });
  if (idClash && idClash.id !== id) return { ok: false, error: `ID ${empId} is already taken by another worker.` };
  const clash = await prisma.worker.findUnique({ where: { name } });
  if (clash && clash.id !== id) return { ok: false, error: "Another worker already has this name." };

  try {
    await prisma.worker.update({
      where: { id },
      data: { empId, name, jobTitle: jobTitle || null, stamp: stamp || null, depts, vacationUntil, usualShift },
    });
  } catch (e) {
    const dup = duplicateField(e);
    if (dup === "empId") return { ok: false, error: `ID ${empId} is already taken by another worker.` };
    if (dup === "name") return { ok: false, error: "Another worker already has this name." };
    return { ok: false, error: userMessage(e, "save the worker") };
  }
  await afterListChange();
  return { ok: true };
}

/** Retire / bring back a worker. Inactive workers leave every dropdown but
 *  stay on the tanks they already made. */
export async function setWorkerActive(formData: FormData): Promise<WorkerActionResult> {
  const guard = await requirePerm("workers.manage");
  if (guard.error) return { ok: false, error: guard.error };

  const id = Number(formData.get("id"));
  const active = formData.get("active") === "on" || formData.get("active") === "true";
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid worker." };

  await prisma.worker.update({ where: { id }, data: { active } });
  await afterListChange();
  return { ok: true };
}

/** Delete a worker outright — refused the moment a hand-out or a shift
 *  record names them: deactivating keeps those records whole. */
export async function deleteWorker(formData: FormData): Promise<WorkerActionResult> {
  const guard = await requirePerm("workers.manage");
  if (guard.error) return { ok: false, error: guard.error };

  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid worker." };

  const [onConsumables, inGroups, onShifts] = await Promise.all([
    // deleted hand-outs count too: the row is still in the table, keeping its worker
    prisma.consumableIssue.count({ where: { workerId: id } }),
    // …and the group hand-outs (several workers, a whole department) he was one of
    prisma.consumableIssueRecipient.count({ where: { workerId: id } }),
    // the shift log's days: deleting the worker would take his rows with him
    // (they cascade), and the day's man-hours already counted would no longer
    // add up to the rows that are left
    prisma.shiftEntry.count({ where: { workerId: id } }),
  ]);
  if (onConsumables + inGroups > 0) {
    return {
      ok: false,
      error: `Their name is on ${onConsumables + inGroups} consumables hand-out(s) — deactivate them instead of deleting, so the record survives.`,
    };
  }
  if (onShifts > 0) {
    return { ok: false, error: `They are on ${onShifts} day(s) of the shift log — deactivate them instead of deleting, so those days keep their record.` };
  }

  await prisma.worker.delete({ where: { id } });
  await afterListChange();
  return { ok: true };
}

/** Send a worker on vacation until a day (inclusive), or bring him back (no day). */
export async function setWorkerVacation(formData: FormData): Promise<WorkerActionResult> {
  const guard = await requirePerm("workers.manage");
  if (guard.error) return { ok: false, error: guard.error };
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return { ok: false, error: "Invalid worker." };
  const raw = String(formData.get("until") ?? "").trim();
  const until = raw ? parseISODate(raw) : null;
  if (raw && !until) return { ok: false, error: "Pick the day he is back." };
  await prisma.worker.update({ where: { id }, data: { vacationUntil: until } });
  revalidateWorkers();
  revalidatePath("/shifts");
  return { ok: true };
}

/** Set the usual shift of several workers at once — the crews swap days for
 *  nights, so it is one save. `changes` is JSON: [{ id, shift }]. It writes
 *  the usual shift only: a day already recorded keeps the shift it was
 *  recorded under. */
export async function setUsualShifts(formData: FormData): Promise<WorkerActionResult> {
  const guard = await requirePerm("workers.manage");
  if (guard.error) return { ok: false, error: guard.error };

  let parsed: unknown;
  try {
    parsed = JSON.parse(String(formData.get("changes") ?? "[]"));
  } catch {
    return { ok: false, error: "The list could not be read — reload the page and try again." };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return { ok: false, error: "Nothing was changed." };
  if (parsed.length > 1000) return { ok: false, error: "Too many workers at once — save them in parts." };
  const wanted = new Map<number, ShiftCode>();
  for (const raw of parsed as Record<string, unknown>[]) {
    const id = Number(raw?.id);
    const shift = String(raw?.shift ?? "");
    if (!Number.isInteger(id) || !isShiftCode(shift)) return { ok: false, error: UNKNOWN_SHIFT };
    wanted.set(id, shift);
  }

  const refused = await prisma.$transaction(async (tx) => {
    // all or nothing: a worker deleted since the list was opened saves nobody
    if ((await tx.worker.count({ where: { id: { in: [...wanted.keys()] } } })) !== wanted.size) return "A worker on the list is no longer there — reload the page.";
    for (const shift of SHIFT_CODES) {
      const ids = [...wanted].filter(([, s]) => s === shift).map(([id]) => id);
      if (ids.length > 0) await tx.worker.updateMany({ where: { id: { in: ids }, usualShift: { not: shift } }, data: { usualShift: shift } });
    }
    return null;
  });
  if (refused) return { ok: false, error: refused };
  revalidateWorkers();
  return { ok: true };
}
