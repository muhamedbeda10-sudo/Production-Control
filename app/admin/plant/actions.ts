"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePerm } from "@/lib/server/auth";
import { machineRecordCount } from "@/lib/server/plant";
import { isUniqueViolation, uniqueViolationTarget, userMessage } from "@/lib/server/errors";
import {
  deptMoveRefusal, isPlantCenter, isPlantDept, machineRefusal, normalizePlantCode, parseCrew, readPlanCode, readThickness, serializePlantLines,
} from "@/lib/domain/plant";

// Plant setup's writes: places, work centres, machines and each machine's
// standing crew. Every write needs plant.manage; every row it touches is in
// Change history (the audit trigger on the four tables). Nothing that holds
// records is deleted: a machine, a centre or a place is retired by
// deactivating it, and deleted only while nothing names it.

export interface PlantActionResult {
  ok: boolean;
  error?: string;
}

const KEY = "plant.manage";

/** The pages that read the plant's machines. */
function revalidatePlant() {
  for (const p of ["/admin/plant", "/admin/workers", "/shifts", "/floor"]) revalidatePath(p);
}

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const idOf = (fd: FormData, k = "id") => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : null;
};
const orderOf = (fd: FormData) => {
  const n = Number(text(fd, "sortOrder") || 0);
  return Number.isInteger(n) && n >= 0 && n <= 9999 ? n : null;
};

function duplicate(e: unknown, what: string): string | null {
  if (!isUniqueViolation(e)) return null;
  return uniqueViolationTarget(e).some((c) => c.includes("planCode")) ? "Another machine already has this plan code." : `Another ${what} already has this code.`;
}

// ---- places ----

export async function saveSite(fd: FormData): Promise<PlantActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  const code = normalizePlantCode(text(fd, "code"));
  const name = text(fd, "name");
  const sortOrder = orderOf(fd);
  if (!code) return { ok: false, error: "Enter the place's code: letters, digits, - and _, up to 20 (HALL-2)." };
  if (!name) return { ok: false, error: "Enter the place's name." };
  if (sortOrder === null) return { ok: false, error: "The order is a whole number from 0." };
  try {
    if (id) await prisma.site.update({ where: { id }, data: { code, name, sortOrder } });
    else await prisma.site.create({ data: { code, name, sortOrder } });
  } catch (e) {
    return { ok: false, error: duplicate(e, "place") ?? userMessage(e, "save the place") };
  }
  revalidatePlant();
  return { ok: true };
}

export async function setSiteActive(fd: FormData): Promise<PlantActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  if (!id) return { ok: false, error: "Invalid place." };
  const active = text(fd, "active") === "true";
  if (!active) {
    const open = await prisma.workCenter.count({ where: { siteId: id, active: true } });
    if (open > 0) return { ok: false, error: `${open} work centre(s) here are still active — move or deactivate them first.` };
  }
  await prisma.site.update({ where: { id }, data: { active } });
  revalidatePlant();
  return { ok: true };
}

export async function deleteSite(fd: FormData): Promise<PlantActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  if (!id) return { ok: false, error: "Invalid place." };
  const centers = await prisma.workCenter.count({ where: { siteId: id } });
  if (centers > 0) return { ok: false, error: `It holds ${centers} work centre(s) — deactivate it instead, or move them first.` };
  await prisma.site.deleteMany({ where: { id } });
  revalidatePlant();
  return { ok: true };
}

// ---- work centres ----

export async function saveWorkCenter(fd: FormData): Promise<PlantActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  const code = normalizePlantCode(text(fd, "code"));
  const name = text(fd, "name");
  const siteId = idOf(fd, "siteId");
  const dept = text(fd, "dept");
  const center = text(fd, "center");
  const productLines = serializePlantLines(fd.getAll("lines").map(String));
  const sortOrder = orderOf(fd);
  if (!code) return { ok: false, error: "Enter the work centre's code: letters, digits, - and _, up to 20 (CUT-LASER)." };
  if (!name) return { ok: false, error: "Enter the work centre's name." };
  if (!siteId) return { ok: false, error: "Pick the place it stands in." };
  if (!isPlantDept(dept)) return { ok: false, error: "Pick its department." };
  if (!isPlantCenter(dept, center)) return { ok: false, error: "Pick the kind of work it does." };
  if (!productLines) return { ok: false, error: "Pick at least one line it works for." };
  if (sortOrder === null) return { ok: false, error: "The order is a whole number from 0." };
  if (!(await prisma.site.findUnique({ where: { id: siteId } }))) return { ok: false, error: "That place is no longer there — reload the page." };

  const refused = await prisma.$transaction(async (tx) => {
    if (id) {
      const before = await tx.workCenter.findUnique({ where: { id }, include: { machines: { select: { id: true } } } });
      if (!before) return "That work centre is no longer there — reload the page.";
      // its machines follow it: a machine with records stays in its department
      if (before.dept !== dept) {
        for (const m of before.machines) {
          const why = deptMoveRefusal(before.dept, dept, await machineRecordCount(m.id));
          if (why) return `A machine in it has records: ${why}`;
        }
      }
      await tx.workCenter.update({ where: { id }, data: { code, name, siteId, dept, center, productLines, sortOrder } });
      await tx.machine.updateMany({ where: { workCenterId: id }, data: { dept, center } });
    } else {
      await tx.workCenter.create({ data: { code, name, siteId, dept, center, productLines, sortOrder } });
    }
    return null;
  }).catch((e: unknown) => duplicate(e, "work centre") ?? userMessage(e, "save the work centre"));
  if (refused) return { ok: false, error: refused };
  revalidatePlant();
  return { ok: true };
}

export async function setWorkCenterActive(fd: FormData): Promise<PlantActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  if (!id) return { ok: false, error: "Invalid work centre." };
  const active = text(fd, "active") === "true";
  if (!active) {
    const open = await prisma.machine.count({ where: { workCenterId: id, active: true } });
    if (open > 0) return { ok: false, error: `${open} machine(s) here are still active — move or deactivate them first.` };
  }
  await prisma.workCenter.update({ where: { id }, data: { active } });
  revalidatePlant();
  return { ok: true };
}

export async function deleteWorkCenter(fd: FormData): Promise<PlantActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  if (!id) return { ok: false, error: "Invalid work centre." };
  const machines = await prisma.machine.count({ where: { workCenterId: id } });
  if (machines > 0) return { ok: false, error: `It holds ${machines} machine(s) — deactivate it instead, or move them first.` };
  await prisma.workCenter.deleteMany({ where: { id } });
  revalidatePlant();
  return { ok: true };
}

// ---- machines ----

export async function saveMachine(fd: FormData): Promise<PlantActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  const workCenterId = idOf(fd, "workCenterId");
  const fields = {
    code: normalizePlantCode(text(fd, "code")),
    name: text(fd, "name"),
    planCode: readPlanCode(text(fd, "planCode")),
    thkMinMm: readThickness(text(fd, "thkMinMm")),
    thkMaxMm: readThickness(text(fd, "thkMaxMm")),
    lines: serializePlantLines(fd.getAll("lines").map(String)),
  };
  const why = machineRefusal(fields);
  if (why) return { ok: false, error: why };
  if (!workCenterId) return { ok: false, error: "Pick the work centre it stands in." };
  const sortOrder = orderOf(fd);
  if (sortOrder === null) return { ok: false, error: "The order is a whole number from 0." };
  const center = await prisma.workCenter.findUnique({ where: { id: workCenterId } });
  if (!center) return { ok: false, error: "That work centre is no longer there — reload the page." };
  const note = text(fd, "note") || null;

  const data = {
    code: fields.code, name: fields.name, planCode: fields.planCode || null, thkMinMm: fields.thkMinMm, thkMaxMm: fields.thkMaxMm,
    productLines: fields.lines, note, sortOrder, workCenterId, dept: center.dept, center: center.center,
  };
  try {
    if (id) {
      const before = await prisma.machine.findUnique({ where: { id } });
      if (!before) return { ok: false, error: "That machine is no longer there — reload the page." };
      const move = deptMoveRefusal(before.dept, center.dept, before.dept === center.dept ? 0 : await machineRecordCount(id));
      if (move) return { ok: false, error: move };
      await prisma.machine.update({ where: { id }, data });
    } else {
      await prisma.machine.create({ data });
    }
  } catch (e) {
    return { ok: false, error: duplicate(e, "machine") ?? userMessage(e, "save the machine") };
  }
  revalidatePlant();
  return { ok: true };
}

export async function setMachineActive(fd: FormData): Promise<PlantActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd);
  if (!id) return { ok: false, error: "Invalid machine." };
  const active = text(fd, "active") === "true";
  if (active) {
    const m = await prisma.machine.findUnique({ where: { id }, include: { workCenter: true } });
    if (m?.workCenter && !m.workCenter.active) return { ok: false, error: "Its work centre is deactivated — activate the work centre first." };
  }
  await prisma.machine.update({ where: { id }, data: { active } });
  revalidatePlant();
  return { ok: true };
}

/** Who works the machine as a rule: the whole crew in one save. A worker made
 *  main here stops being main on any other machine (one main machine each). */
export async function saveMachineCrew(fd: FormData): Promise<PlantActionResult> {
  const guard = await requirePerm(KEY);
  if (guard.error) return { ok: false, error: guard.error };
  const machineId = idOf(fd, "machineId");
  if (!machineId) return { ok: false, error: "Invalid machine." };
  const crew = parseCrew(text(fd, "crew"));
  if (!crew) return { ok: false, error: "The crew could not be read — reload the page and try again." };
  const by = guard.user?.name ?? null;

  const refused = await prisma.$transaction(async (tx) => {
    if (!(await tx.machine.findUnique({ where: { id: machineId } }))) return "That machine is no longer there — reload the page.";
    const ids = crew.map((c) => c.workerId);
    const now = await tx.workerMachine.findMany({ where: { machineId } });
    // a worker joining the crew must be active; one already on it and since
    // deactivated stays until taken off (else no save of the crew could pass)
    const had0 = new Set(now.map((r) => r.workerId));
    const joining = ids.filter((w) => !had0.has(w));
    if (joining.length > 0 && (await tx.worker.count({ where: { id: { in: joining }, active: true } })) !== joining.length) return "A worker being added is no longer active — reload the page.";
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
    return null;
  }).catch((e: unknown) => userMessage(e, "save the crew"));
  if (refused) return { ok: false, error: refused };
  revalidatePlant();
  return { ok: true };
}
