import "server-only";
import { prisma } from "@/lib/db";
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
  /** Its minutes to handle one 1220 x 2440 sheet (null = none; #526, ADR 0066). */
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
