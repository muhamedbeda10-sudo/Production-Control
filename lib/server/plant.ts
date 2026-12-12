import "server-only";
import type { Machine, Prisma } from "@prisma/client";
import type { z } from "zod";
import { prisma } from "@/lib/db";
import { deptMoveRefusal, machineRefusal, normalizePlantCode, readHandlingMin, readPlanCode, readSpeedPct, readThickness } from "@/lib/domain/plant";
import type { saveMachineSchema } from "@/lib/schemas/plant";
import { UserError, isUniqueViolation, uniqueViolationTarget } from "@/lib/server/errors";
import { parseWorkerSections } from "@/lib/domain/workers";
import { sectionLabel } from "@/lib/domain/workerSections";

// Plant setup's read: every place, its work centres and their machines, each
// machine with its standing crew, and the workers who can be put on one.
// Inactive rows are read too — the screen shows them dimmed, to bring back.

export interface CrewDTO {
  workerId: number;
  empId: string;
  name: string;
  main: boolean;
  active: boolean;
}

export interface MachineDTO {
  id: number;
  code: string;
  name: string;
  dept: string;
  center: string;
  workCenterId: number | null;
  planCode: string | null;
  thkMinMm: number | null;
  thkMaxMm: number | null;
  /** Its cutting speed setting, % of the parameter speed (null = 100; #493). */
  cutSpeedPct: number | null;
  /** Its minutes to handle one 1220 x 2440 sheet (null = none; #526, ADR 0068). */
  handlingMinPerSheet: number | null;
  productLines: string;
  note: string | null;
  /** Its rate as the plant states it ("45-50") and in what, where from, how sure (ADR 0043; the planner reads it). */
  rate: string | null;
  rateUnit: string | null;
  rateSource: string | null;
  rateConfidence: string | null;
  active: boolean;
  sortOrder: number;
  crew: CrewDTO[];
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

/** A worker the crew picker offers. */
export interface CrewCandidate {
  id: number;
  empId: string;
  name: string;
  sections: string;
}

export interface PlantData {
  sites: SiteDTO[];
  centers: WorkCenterDTO[];
  machines: MachineDTO[];
  workers: CrewCandidate[];
}

export async function getPlant(): Promise<PlantData> {
  const [sites, centers, machines, workers] = await Promise.all([
    prisma.site.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
    prisma.workCenter.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
    prisma.machine.findMany({
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
      include: { crew: { include: { worker: { select: { empId: true, name: true, active: true } } } } },
    }),
    prisma.worker.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, empId: true, name: true, depts: true } }),
  ]);
  return {
    sites: sites.map((s) => ({ id: s.id, code: s.code, name: s.name, active: s.active, sortOrder: s.sortOrder })),
    centers: centers.map((c) => ({ id: c.id, code: c.code, name: c.name, siteId: c.siteId, dept: c.dept, center: c.center, productLines: c.productLines, active: c.active, sortOrder: c.sortOrder })),
    machines: machines.map((m) => ({
      id: m.id, code: m.code, name: m.name, dept: m.dept, center: m.center, workCenterId: m.workCenterId, planCode: m.planCode,
      thkMinMm: m.thkMinMm, thkMaxMm: m.thkMaxMm, cutSpeedPct: m.cutSpeedPct, handlingMinPerSheet: m.handlingMinPerSheet, productLines: m.productLines, note: m.note, active: m.active, sortOrder: m.sortOrder,
      rate: m.rate, rateUnit: m.rateUnit, rateSource: m.rateSource, rateConfidence: m.rateConfidence,
      crew: m.crew
        .map((c) => ({ workerId: c.workerId, empId: c.worker.empId, name: c.worker.name, main: c.main, active: c.worker.active }))
        .sort((a, b) => Number(b.main) - Number(a.main) || a.name.localeCompare(b.name)),
    })),
    workers: workers.map((w) => ({ id: w.id, empId: w.empId, name: w.name, sections: parseWorkerSections(w.depts).map(sectionLabel).join(", ") })),
  };
}

/** The machines a worker is on as a rule, his main one first — for his card on Production Workers. */
export async function getWorkerMachines(): Promise<Map<number, { code: string; name: string; main: boolean }[]>> {
  const rows = await prisma.workerMachine.findMany({ include: { machine: { select: { code: true, name: true, active: true } } } });
  const out = new Map<number, { code: string; name: string; main: boolean }[]>();
  for (const r of rows) {
    if (!r.machine.active) continue;
    const list = out.get(r.workerId) ?? [];
    list.push({ code: r.machine.code, name: r.machine.name, main: r.main });
    out.set(r.workerId, list);
  }
  for (const list of out.values()) list.sort((a, b) => Number(b.main) - Number(a.main) || a.code.localeCompare(b.code));
  return out;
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

// ---- the machine's save (Plant setup's form, and the assistant's laser times card, ADR 0068) ----

/** A save that hit a code (or a plan code) another row already has: said by what was saved. */
export async function noDuplicate<T>(what: string, save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    throw new UserError(uniqueViolationTarget(e).some((c) => c.includes("planCode")) ? "Another machine already has this plan code." : `Another ${what} already has this code.`, "conflict");
  }
}

export const GONE = (what: string) => new UserError(`That ${what} is no longer there — reload the page.`, "stale");

const isNotFound = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2025";

export type MachineInput = z.output<typeof saveMachineSchema>;

/** A machine as Plant setup's form sends it back unchanged: what a change of one of its figures starts from. */
export const machineInputOf = (m: Machine): MachineInput => {
  const t = (v: number | null) => (v === null ? "" : String(v));
  return {
    id: m.id, workCenterId: m.workCenterId, code: m.code, name: m.name, planCode: m.planCode ?? "", thkMinMm: t(m.thkMinMm), thkMaxMm: t(m.thkMaxMm),
    cutSpeedPct: t(m.cutSpeedPct), handlingMinPerSheet: t(m.handlingMinPerSheet), lines: m.productLines, sortOrder: m.sortOrder, note: m.note ?? "",
    rate: m.rate ?? "", rateUnit: m.rateUnit ?? "", rateSource: m.rateSource ?? "", rateConfidence: m.rateConfidence ?? "",
  };
};

/** Plant setup's save of a machine, checked as its form is: a new one, or a change of one (`ifUpdatedAt`: only while it
 *  is as it was read, else a "stale" refusal). Every change in Change history (the audit trigger on Machine). */
export async function saveMachineRecord(input: MachineInput, ifUpdatedAt?: Date): Promise<void> {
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
    // only while it is as it was read (by the caller, else just above): a save in between is not written over
    await noDuplicate("machine", () => prisma.machine.update({ where: { id, updatedAt: ifUpdatedAt ?? before.updatedAt }, data })).catch((e) => {
      throw isNotFound(e) ? new UserError("The machine changed in Plant setup since it was read: ask again.", "stale") : e;
    });
  } else {
    await noDuplicate("machine", () => prisma.machine.create({ data }));
  }
}

/** The plant's lasers: the machines whose plan code has cut parameters in the Planning library (#526), by plan code. */
export async function laserMachines<S extends Prisma.MachineSelect>(select: S): Promise<Prisma.MachineGetPayload<{ select: S }>[]> {
  const codes = await prisma.libLaserCutParam.findMany({ distinct: ["machineCode"], select: { machineCode: true } });
  return prisma.machine.findMany({ where: { planCode: { in: codes.map((c) => c.machineCode) } }, select, orderBy: { planCode: "asc" } }) as Promise<Prisma.MachineGetPayload<{ select: S }>[]>;
}
