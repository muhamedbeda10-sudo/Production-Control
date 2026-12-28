import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { TrackSettings } from "@/lib/tracking/engine";
import { settingsOfTables, tablesOfSettings, type PlantSettingsRows } from "@/lib/tracking/plantSettings";
import { DEFAULT_OFF_DAYS } from "@/lib/domain/shifts";

// The plant's settings the engine reads (ADR 0083, #629): the departments with their papers, the machines' names as
// papers write them (the one machine list, ADR 0114), the dated targets (ADR 0123) and off days, and the Configuration's components, MTR items and paper BoM corrections. They were
// the planning sheet's Lists tab; read here on every load of the inputs (lib/server/tracking.ts loadInputs).

type Db = Prisma.TransactionClient | typeof prisma;

/** The tables' rows, each list in its screen order. */
export async function plantSettingsRows(db: Db = prisma): Promise<PlantSettingsRows> {
  const [settings, depts, papers, machines, targets, components, mtrItems, routes, routing, programs] = await Promise.all([
    db.settings.findUnique({ where: { id: 1 }, select: { offDays: true } }),
    db.plantDept.findMany({ select: { name: true, area: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    db.plantDeptPaper.findMany({ select: { line: true, dayPaper: true, nightPaper: true, sortOrder: true, dept: { select: { name: true } } }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    db.machine.findMany({ where: { active: true }, select: { name: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    db.target.findMany({ select: { line: true, stage: true, component: true, machine: true, perDay: true, fromDay: true, toDay: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    db.libComponent.findMany({ select: { line: true, name: true, perUnit: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    db.libMtrItem.findMany({ select: { item: true, component: true, setPart: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    db.libBomRoute.findMany({ select: { bom: true, component: true, mo: true, decided: true }, orderBy: { id: "asc" } }),
    db.libRouting.findMany({ select: { line: true, component: true, partNo: true, step: true, stage: true, machines: true, finish: true, note: true, closesFrom: true }, orderBy: [{ line: "asc" }, { component: "asc" }, { step: "asc" }, { id: "asc" }] }),
    db.cutProgram.findMany({ select: { fg: true, no: true, name: true, also: true, thickness: true, minutes: true, machine: true, fromDay: true }, orderBy: [{ fg: "asc" }, { no: "asc" }] }),
  ]);
  return {
    offDays: settings?.offDays ?? DEFAULT_OFF_DAYS,
    depts, machines, targets, components, mtrItems, routes, routing, programs,
    papers: papers.map((p) => ({ dept: p.dept.name, line: p.line, dayPaper: p.dayPaper, nightPaper: p.nightPaper, sortOrder: p.sortOrder })),
  };
}

/** The settings the engine reads now. */
export async function plantSettings(db: Db = prisma): Promise<TrackSettings> {
  return settingsOfTables(await plantSettingsRows(db));
}

/** An empty database (no department and no component yet: a developer's copy, the first start's seed) takes an inputs
 *  file's settings; one that holds any is left as it is (Plant setup's own edits are never overwritten). */
export async function seedPlantSettings(tx: Prisma.TransactionClient, s: TrackSettings): Promise<boolean> {
  const [depts, comps] = await Promise.all([tx.plantDept.count(), tx.libComponent.count()]);
  if (depts || comps) return false;
  const t = tablesOfSettings(s);
  await tx.settings.upsert({ where: { id: 1 }, create: { id: 1, offDays: t.offDays }, update: { offDays: t.offDays } });
  await tx.plantDept.createMany({ skipDuplicates: true, data: [...t.depts] });
  const deptId = new Map((await tx.plantDept.findMany({ select: { id: true, name: true } })).map((d) => [d.name, d.id]));
  await tx.plantDeptPaper.createMany({ skipDuplicates: true, data: t.papers.flatMap((p) => { const id = deptId.get(p.dept); return id ? [{ deptId: id, line: p.line, dayPaper: p.dayPaper, nightPaper: p.nightPaper, sortOrder: p.sortOrder }] : []; }) });
  await tx.machine.createMany({ skipDuplicates: true, data: [...t.machines] });
  await tx.target.createMany({ skipDuplicates: true, data: [...t.targets] });
  await tx.libComponent.createMany({ skipDuplicates: true, data: [...t.components] });
  await tx.libMtrItem.createMany({ skipDuplicates: true, data: [...t.mtrItems] });
  await tx.libBomRoute.createMany({ skipDuplicates: true, data: [...t.routes] });
  await tx.libRouting.createMany({ skipDuplicates: true, data: [...t.routing] });
  await tx.cutProgram.createMany({ skipDuplicates: true, data: [...t.programs] });
  return true;
}
