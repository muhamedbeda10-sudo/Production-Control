"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { action } from "@/lib/server/action";
import { machineRecordCount } from "@/lib/server/plant";
import { UserError, isUniqueViolation, uniqueViolationTarget } from "@/lib/server/errors";
import { deptMoveRefusal, isPlantCenter, isPlantDept, machineRefusal, normalizePlantCode, parseCrew, readHandlingMin, readPlanCode, readSpeedPct, readThickness } from "@/lib/domain/plant";
import {
  deleteSiteSchema, deleteWorkCenterSchema, saveMachineCrewSchema, saveMachineSchema, saveSiteSchema, saveWorkCenterSchema,
  setMachineActiveSchema, setSiteActiveSchema, setWorkCenterActiveSchema,
} from "@/lib/schemas/plant";

// Plant setup's writes: places, work centres, machines and each machine's
// standing crew. Every write needs plant.manage; every row it touches is in
// Change history (the audit trigger on the four tables). Nothing that holds
// records is deleted: a machine, a centre or a place is retired by
// deactivating it, and deleted only while nothing names it.

const KEY = "plant.manage";

/** The pages that read the plant's machines. */
function revalidatePlant() {
  for (const p of ["/admin/plant", "/admin/workers", "/shifts"]) revalidatePath(p);
}

/** A save that hit a code (or a plan code) another row already has: said by what was saved. */
async function noDuplicate<T>(what: string, save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    throw new UserError(uniqueViolationTarget(e).some((c) => c.includes("planCode")) ? "Another machine already has this plan code." : `Another ${what} already has this code.`, "conflict");
  }
}

const GONE = (what: string) => new UserError(`That ${what} is no longer there — reload the page.`, "stale");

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
  const { id, workCenterId, sortOrder } = input;
  const fields = {
    code: normalizePlantCode(input.code),
    name: input.name,
    planCode: readPlanCode(input.planCode),
    thkMinMm: readThickness(input.thkMinMm),
    thkMaxMm: readThickness(input.thkMaxMm),
    cutSpeedPct: readSpeedPct(input.cutSpeedPct),
    handlingMinPerSheet: readHandlingMin(input.handlingMinPerSheet),
    lines: input.lines,
  };
  const why = machineRefusal(fields);
  if (why) throw new UserError(why);
  if (!workCenterId) throw new UserError("Pick the work centre it stands in.");
  const center = await prisma.workCenter.findUnique({ where: { id: workCenterId } });
  if (!center) throw GONE("work centre");

  const data = {
    code: fields.code, name: fields.name, planCode: fields.planCode || null, thkMinMm: fields.thkMinMm, thkMaxMm: fields.thkMaxMm,
    cutSpeedPct: fields.cutSpeedPct, handlingMinPerSheet: fields.handlingMinPerSheet, productLines: fields.lines, note: input.note || null, sortOrder, workCenterId, dept: center.dept, center: center.center,
    rate: input.rate || null, rateUnit: input.rateUnit || null, rateSource: input.rateSource || null, rateConfidence: input.rateConfidence || null,
  };
  if (id) {
    const before = await prisma.machine.findUnique({ where: { id } });
    if (!before) throw GONE("machine");
    const move = deptMoveRefusal(before.dept, center.dept, before.dept === center.dept ? 0 : await machineRecordCount(id));
    if (move) throw new UserError(move);
    await noDuplicate("machine", () => prisma.machine.update({ where: { id }, data }));
  } else {
    await noDuplicate("machine", () => prisma.machine.create({ data }));
  }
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

/** Who works the machine as a rule: the whole crew in one save. A worker made
 *  main here stops being main on any other machine (one main machine each). */
export const saveMachineCrew = action(saveMachineCrewSchema, { perm: KEY }, async ({ machineId, crew: sent }, { user }) => {
  const crew = parseCrew(sent);
  if (!crew) throw new UserError("The crew could not be read — reload the page and try again.");
  const by = user.name ?? null;

  await prisma.$transaction(async (tx) => {
    if (!(await tx.machine.findUnique({ where: { id: machineId } }))) throw GONE("machine");
    const ids = crew.map((c) => c.workerId);
    const now = await tx.workerMachine.findMany({ where: { machineId } });
    // a worker joining the crew must be active; one already on it and since
    // deactivated stays until taken off (else no save of the crew could pass)
    const had0 = new Set(now.map((r) => r.workerId));
    const joining = ids.filter((w) => !had0.has(w));
    if (joining.length > 0 && (await tx.worker.count({ where: { id: { in: joining }, active: true } })) !== joining.length) throw new UserError("A worker being added is no longer active — reload the page.", "stale");
    const keep = new Set(ids);
    const gone = now.filter((r) => !keep.has(r.workerId)).map((r) => r.id);
    if (gone.length > 0) await tx.workerMachine.deleteMany({ where: { id: { in: gone } } });
    const mains = crew.filter((c) => c.main).map((c) => c.workerId);
    // one main machine each: off the others first, so the unique index holds
    if (mains.length > 0) await tx.workerMachine.updateMany({ where: { workerId: { in: mains }, machineId: { not: machineId }, main: true }, data: { main: false } });
    const had = new Map(now.map((r) => [r.workerId, r]));
    for (const c of crew) {
      const row = had.get(c.workerId);
      if (!row) await tx.workerMachine.create({ data: { workerId: c.workerId, machineId, main: c.main, setBy: by } });
      else if (row.main !== c.main) await tx.workerMachine.update({ where: { id: row.id }, data: { main: c.main, setBy: by } });
    }
  });
  revalidatePlant();
}, "save the crew");
