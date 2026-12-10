"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { serializeWorkerDepts } from "@/lib/server/workers";
import { parseISODate } from "@/lib/domain/dates";
import { SHIFT_CODES, type ShiftCode } from "@/lib/domain/shifts";
import { UserError, isUniqueViolation, uniqueViolationTarget } from "@/lib/server/errors";
import {
  createWorkerSchema, deleteWorkerSchema, setUsualShiftsSchema, setWorkerActiveSchema, setWorkerVacationSchema, updateWorkerSchema,
} from "@/lib/schemas/workers";
import type { z } from "zod";

// The shop-floor workers list: who is counted on the shift log.
// Deactivating is the way to retire someone — deleting is only
// offered while nothing of theirs exists yet, so a record never loses the
// name of the person on it.

const KEY = "workers.manage";
const PATHS = ["/admin/workers", "/shifts"];

function revalidateWorkers() {
  for (const p of PATHS) revalidatePath(p);
}

const ID_TAKEN = (empId: string) => new UserError(`ID ${empId} is already taken by another worker.`, "conflict", { empId: "Already taken." });

/** A worker's card as it is saved; refused when it names no section. */
function cardOf(input: z.output<typeof createWorkerSchema>) {
  const { empId, name, jobTitle, stamp, usualShift } = input;
  const depts = serializeWorkerDepts(input.depts);
  if (!depts) throw new UserError("Pick at least one section they work in.");
  return { empId, name, jobTitle: jobTitle || null, stamp: stamp || null, depts, vacationUntil: parseISODate(input.vacationUntil), usualShift };
}

/** A save that hit the ID or the name of another worker (two saves passed the checks at once, Prisma P2002). */
async function noDuplicate(empId: string, nameTaken: string, save: () => Promise<unknown>) {
  try {
    await save();
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    if (uniqueViolationTarget(e).some((col) => col.includes("empId"))) throw ID_TAKEN(empId);
    throw new UserError(nameTaken, "conflict", { name: "Already taken." });
  }
}

export const createWorker = action(createWorkerSchema, { perm: KEY }, async (input) => {
  const data = cardOf(input);
  const NAME_TAKEN = "A worker with this name already exists.";
  if (await prisma.worker.findUnique({ where: { empId: data.empId } })) throw ID_TAKEN(data.empId);
  if (await prisma.worker.findUnique({ where: { name: data.name } })) throw new UserError(NAME_TAKEN, "conflict", { name: "Already taken." });
  await noDuplicate(data.empId, NAME_TAKEN, () => prisma.worker.create({ data }));
  revalidateWorkers();
}, "add the worker");

export const updateWorker = action(updateWorkerSchema, { perm: KEY }, async ({ id, ...input }) => {
  const data = cardOf(input);
  const NAME_TAKEN = "Another worker already has this name.";
  const idClash = await prisma.worker.findUnique({ where: { empId: data.empId } });
  if (idClash && idClash.id !== id) throw ID_TAKEN(data.empId);
  const clash = await prisma.worker.findUnique({ where: { name: data.name } });
  if (clash && clash.id !== id) throw new UserError(NAME_TAKEN, "conflict", { name: "Already taken." });
  await noDuplicate(data.empId, NAME_TAKEN, () => prisma.worker.update({ where: { id }, data }));
  revalidateWorkers();
}, "save the worker");

/** Retire / bring back a worker. Inactive workers leave every dropdown but
 *  stay on the tanks they already made. */
export const setWorkerActive = action(setWorkerActiveSchema, { perm: KEY }, async ({ id, active }) => {
  await prisma.worker.update({ where: { id }, data: { active } });
  revalidateWorkers();
}, "change the worker");

/** Delete a worker outright — refused the moment a hand-out or a shift
 *  record names them: deactivating keeps those records whole. */
export const deleteWorker = action(deleteWorkerSchema, { perm: KEY }, async ({ id }) => {
  // the shift log's days: deleting the worker would take his rows with him
  // (they cascade), and the day's man-hours already counted would no longer
  // add up to the rows that are left
  const onShifts = await prisma.shiftEntry.count({ where: { workerId: id } });
  if (onShifts > 0) throw new UserError(`They are on ${onShifts} day(s) of the shift log — deactivate them instead of deleting, so those days keep their record.`);
  await prisma.worker.delete({ where: { id } });
  revalidateWorkers();
}, "delete the worker");

/** Send a worker on vacation until a day (inclusive), or bring him back (no day). */
export const setWorkerVacation = action(setWorkerVacationSchema, { perm: KEY }, async ({ id, until: raw }) => {
  const until = raw ? parseISODate(raw) : null;
  if (raw && !until) throw new UserError("Pick the day he is back.", "invalid", { until: "Pick the day he is back." });
  await prisma.worker.update({ where: { id }, data: { vacationUntil: until } });
  revalidateWorkers();
}, "save the vacation");

/** Set the usual shift of several workers at once — the crews swap days for
 *  nights, so it is one save. `changes` is JSON: [{ id, shift }]. It writes
 *  the usual shift only: a day already recorded keeps the shift it was
 *  recorded under. */
export const setUsualShifts = action(setUsualShiftsSchema, { perm: KEY }, async ({ changes }) => {
  const wanted = new Map<number, ShiftCode>(changes.map((c) => [c.id, c.shift]));
  await prisma.$transaction(async (tx) => {
    // all or nothing: a worker deleted since the list was opened saves nobody
    if ((await tx.worker.count({ where: { id: { in: [...wanted.keys()] } } })) !== wanted.size) throw new UserError("A worker on the list is no longer there — reload the page.", "stale");
    for (const shift of SHIFT_CODES) {
      const ids = [...wanted].filter(([, s]) => s === shift).map(([id]) => id);
      if (ids.length > 0) await tx.worker.updateMany({ where: { id: { in: ids }, usualShift: { not: shift } }, data: { usualShift: shift } });
    }
  });
  revalidateWorkers();
}, "save the usual shifts");
