"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { GONE, machineRecordCount, noDuplicate, saveMachineRecord } from "@/lib/server/plant";
import { UserError } from "@/lib/server/errors";
import { deptMoveRefusal, isPlantCenter, isPlantDept } from "@/lib/domain/plant";
import {
  deleteSiteSchema, deleteWorkCenterSchema, saveMachineSchema, saveSiteSchema, saveWorkCenterSchema,
  setMachineActiveSchema, setSiteActiveSchema, setWorkCenterActiveSchema,
} from "@/lib/schemas/plant";

// Plant setup's writes: places, work centres and machines. Every write needs plant.manage; every row it touches is in
// Change history (the audit trigger on the four tables). Nothing that holds
// records is deleted: a machine, a centre or a place is retired by
// deactivating it, and deleted only while nothing names it.

const KEY = "plant.manage";

/** The pages that read the plant's machines. */
function revalidatePlant() {
  for (const p of ["/admin/plant", "/shifts"]) revalidatePath(p);
}

// ---- places ----

export const saveSite = action(saveSiteSchema, { perm: KEY }, async ({ id, code, name, sortOrder }) => {
  await noDuplicate("place", () => (id ? prisma.site.update({ where: { id }, data: { code, name, sortOrder } }) : prisma.site.create({ data: { code, name, sortOrder } })));
  revalidatePlant();
}, "save the place");

export const setSiteActive = action(setSiteActiveSchema, { perm: KEY }, async ({ id, active }) => {
  if (!active) {
    const open = await prisma.workCenter.count({ where: { siteId: id, active: true } });
    if (open > 0) throw new UserError(`${open} work centre(s) here are still active — move or deactivate them first.`);
  }
  await prisma.site.update({ where: { id }, data: { active } });
  revalidatePlant();
}, "change the place");

export const deleteSite = action(deleteSiteSchema, { perm: KEY }, async ({ id }) => {
  const centers = await prisma.workCenter.count({ where: { siteId: id } });
  if (centers > 0) throw new UserError(`It holds ${centers} work centre(s) — deactivate it instead, or move them first.`);
  await prisma.site.deleteMany({ where: { id } });
  revalidatePlant();
}, "delete the place");

// ---- work centres ----

export const saveWorkCenter = action(saveWorkCenterSchema, { perm: KEY }, async ({ id, code, name, siteId, dept, center, lines: productLines, sortOrder }) => {
  if (!siteId) throw new UserError("Pick the place it stands in.");
  if (!isPlantDept(dept)) throw new UserError("Pick its department.");
  if (!isPlantCenter(dept, center)) throw new UserError("Pick the kind of work it does.");
  if (!productLines) throw new UserError("Pick at least one line it works for.");
  if (!(await prisma.site.findUnique({ where: { id: siteId } }))) throw GONE("place");

  await noDuplicate("work centre", () => prisma.$transaction(async (tx) => {
    if (id) {
      const before = await tx.workCenter.findUnique({ where: { id }, include: { machines: { select: { id: true } } } });
      if (!before) throw GONE("work centre");
      // its machines follow it: a machine with records stays in its department
      if (before.dept !== dept) {
        for (const m of before.machines) {
          const why = deptMoveRefusal(before.dept, dept, await machineRecordCount(m.id));
          if (why) throw new UserError(`A machine in it has records: ${why}`);
        }
      }
      await tx.workCenter.update({ where: { id }, data: { code, name, siteId, dept, center, productLines, sortOrder } });
      await tx.machine.updateMany({ where: { workCenterId: id }, data: { dept, center } });
    } else {
      await tx.workCenter.create({ data: { code, name, siteId, dept, center, productLines, sortOrder } });
    }
  }));
  revalidatePlant();
}, "save the work centre");

export const setWorkCenterActive = action(setWorkCenterActiveSchema, { perm: KEY }, async ({ id, active }) => {
  if (!active) {
    const open = await prisma.machine.count({ where: { workCenterId: id, active: true } });
    if (open > 0) throw new UserError(`${open} machine(s) here are still active — move or deactivate them first.`);
  }
  await prisma.workCenter.update({ where: { id }, data: { active } });
  revalidatePlant();
}, "change the work centre");

export const deleteWorkCenter = action(deleteWorkCenterSchema, { perm: KEY }, async ({ id }) => {
  const machines = await prisma.machine.count({ where: { workCenterId: id } });
  if (machines > 0) throw new UserError(`It holds ${machines} machine(s) — deactivate it instead, or move them first.`);
  await prisma.workCenter.deleteMany({ where: { id } });
  revalidatePlant();
}, "delete the work centre");

// ---- machines ----

export const saveMachine = action(saveMachineSchema, { perm: KEY }, async (input) => {
  await saveMachineRecord(input);
  revalidatePlant();
}, "save the machine");

export const setMachineActive = action(setMachineActiveSchema, { perm: KEY }, async ({ id, active }) => {
  if (active) {
    const m = await prisma.machine.findUnique({ where: { id }, include: { workCenter: true } });
    if (m?.workCenter && !m.workCenter.active) throw new UserError("Its work centre is deactivated — activate the work centre first.");
  }
  await prisma.machine.update({ where: { id }, data: { active } });
  revalidatePlant();
}, "change the machine");

