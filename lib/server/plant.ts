import "server-only";
import type { z } from "zod";
import { prisma } from "@/lib/db";
import { deptMoveRefusal, machineRefusal, normalizePlantCode } from "@/lib/domain/plant";
import type { saveMachineSchema } from "@/lib/schemas/plant";
import { UserError, isUniqueViolation } from "@/lib/server/errors";

// Plant setup's read: every place, its work centres and their machines.
// Inactive rows are read too — the screen shows them dimmed, to bring back.

export interface MachineDTO {
  id: number;
  code: string;
  name: string;
  dept: string;
  center: string;
  workCenterId: number | null;
  productLines: string;
  note: string | null;
  active: boolean;
  sortOrder: number;
}

export interface WorkCenterDTO {
  id: number;
  code: string;
  name: string;
  siteId: number;
  dept: string;
  center: string;
  productLines: string;
  active: boolean;
  sortOrder: number;
}

export interface SiteDTO {
  id: number;
  code: string;
  name: string;
  active: boolean;
  sortOrder: number;
}

export interface PlantData {
  sites: SiteDTO[];
  centers: WorkCenterDTO[];
  machines: MachineDTO[];
}

export async function getPlant(): Promise<PlantData> {
  const [sites, centers, machines] = await Promise.all([
    prisma.site.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
    prisma.workCenter.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
    prisma.machine.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
  ]);
  return {
    sites: sites.map((s) => ({ id: s.id, code: s.code, name: s.name, active: s.active, sortOrder: s.sortOrder })),
    centers: centers.map((c) => ({ id: c.id, code: c.code, name: c.name, siteId: c.siteId, dept: c.dept, center: c.center, productLines: c.productLines, active: c.active, sortOrder: c.sortOrder })),
    machines: machines.map((m) => ({
      id: m.id, code: m.code, name: m.name, dept: m.dept, center: m.center, workCenterId: m.workCenterId,
      productLines: m.productLines, note: m.note, active: m.active, sortOrder: m.sortOrder,
    })),
  };
}

/** How many records name a machine — what keeps it in its department. */
export async function machineRecordCount(id: number): Promise<number> {
  const [downtime, queue, sheets, jobs] = await Promise.all([
    prisma.machineDowntime.count({ where: { machineId: id } }),
    prisma.worklistMachine.count({ where: { machineId: id } }),
    prisma.sheetCutLog.count({ where: { machineId: id } }),
    prisma.manualJob.count({ where: { machineId: id } }),
  ]);
  return downtime + queue + sheets + jobs;
}

// ---- the machine's save (Plant setup's form) ----

/** A save that hit a code another row already has: said by what was saved. */
export async function noDuplicate<T>(what: string, save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    throw new UserError(`Another ${what} already has this code.`, "conflict");
  }
}

export const GONE = (what: string) => new UserError(`That ${what} is no longer there — reload the page.`, "stale");

const isNotFound = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2025";

export type MachineInput = z.output<typeof saveMachineSchema>;

/** Plant setup's save of a machine, checked as its form is: a new one, or a change of one (`ifUpdatedAt`: only while it
 *  is as it was read, else a "stale" refusal). Every change in Change history (the audit trigger on Machine). */
export async function saveMachineRecord(input: MachineInput, ifUpdatedAt?: Date): Promise<void> {
  const { id, workCenterId, sortOrder } = input;
  const fields = {
    code: normalizePlantCode(input.code),
    name: input.name,
    lines: input.lines,
  };
  const why = machineRefusal(fields);
  if (why) throw new UserError(why);
  if (!workCenterId) throw new UserError("Pick the work centre it stands in.");
  const center = await prisma.workCenter.findUnique({ where: { id: workCenterId } });
  if (!center) throw GONE("work centre");

  const data = {
    code: fields.code, name: fields.name, productLines: fields.lines, note: input.note || null, sortOrder, workCenterId, dept: center.dept, center: center.center,
  };
  if (id) {
    const before = await prisma.machine.findUnique({ where: { id } });
    if (!before) throw GONE("machine");
    const move = deptMoveRefusal(before.dept, center.dept, before.dept === center.dept ? 0 : await machineRecordCount(id));
    if (move) throw new UserError(move);
    // only while it is as it was read (by the caller, else just above): a save in between is not written over
    await noDuplicate("machine", () => prisma.machine.update({ where: { id, updatedAt: ifUpdatedAt ?? before.updatedAt }, data })).catch((e) => {
      throw isNotFound(e) ? new UserError("The machine changed in Plant setup since it was read: ask again.", "stale") : e;
    });
  } else {
    await noDuplicate("machine", () => prisma.machine.create({ data }));
  }
}
