import "server-only";
import { prisma } from "@/lib/db";
import { factoryToday } from "@/lib/domain/dates";
import { downtimeLabel } from "@/lib/domain/downtime";
import { elapsedStopHours } from "@/lib/domain/downtimePeriods";
import { ralCode, type FloorZone } from "@/lib/domain/floor3d";
import { crewByZone, floorMachines, floorTodaySeen, type FloorJob, type FloorMachine } from "@/lib/domain/floorMachines";
import { isOnHold } from "@/lib/domain/hold";
import { jobName, manualIdOf } from "@/lib/domain/manualJob";
import { isLvItem } from "@/lib/domain/meterBox";
import { getSettings } from "@/lib/server/data";

// The 3D FLOOR's machines and people (/floor): what each active machine is
// doing now — the stop open on it, the jobs marked running on it that are
// still open — who the shift log put on it today, what was recorded done on
// it today, and the people each bay has in today. Read off the Machines
// worklist's, the downtime's, the shift log's and the ledger's own rows.
// Read only.

export interface FloorMachinesData {
  machines: FloorMachine[];
  /** Whether the machines are planned (Settings): without it only the stops are known. */
  planned: boolean;
}

/** Every active machine as the records have it now. The stops and the crews are the shift log's: read only for
 *  an account that sees Shifts (`shifts`) — without them a machine is running or has no job, and never stopped. */
export async function getFloorMachines({ shifts }: { shifts: boolean }): Promise<FloorMachinesData> {
  const today = factoryToday();
  const now = new Date();
  const [settings, machines, running, stops, crew, done] = await Promise.all([
    getSettings(),
    prisma.machine.findMany({ where: { active: true }, orderBy: [{ dept: "asc" }, { sortOrder: "asc" }, { code: "asc" }] }),
    prisma.worklistMachine.findMany({ where: { running: true }, orderBy: { rank: "asc" }, select: { machineId: true, mo: true, bom: true, item: true } }),
    shifts ? prisma.machineDowntime.findMany({ where: { isOpen: true, machineId: { not: null } }, orderBy: { createdAt: "asc" } }) : [],
    shifts ? prisma.shiftEntry.groupBy({ by: ["machineId"], where: { date: today, present: true, machineId: { not: null } }, _count: { _all: true } }) : [],
    prisma.handoverEntry.groupBy({ by: ["machineId"], where: { date: today, machineId: { not: null } }, _sum: { qty: true } }),
  ]);
  // a line stays marked running until someone unmarks it: only the jobs still open count — an open order
  // not on hold, a sheet job with sheets left to cut
  const jobIds = [...new Set(running.flatMap((r) => manualIdOf(r.mo) ?? []))];
  const mos = [...new Set(running.filter((r) => r.mo && manualIdOf(r.mo) === null).map((r) => r.mo))];
  const [orders, jobs] = await Promise.all([
    mos.length === 0 ? [] : prisma.masterOrder.findMany({ where: { mo: { in: mos } }, select: { mo: true, status: true, holdAt: true, colorRal: true } }),
    jobIds.length === 0 ? [] : prisma.manualJob.findMany({ where: { id: { in: jobIds } }, select: { id: true, title: true, bySheet: true, qty: true, doneQty: true, material: true, thicknessMm: true, sheetSize: true } }),
  ]);
  const orderOf = new Map(orders.filter((o) => o.status === "open" && !isOnHold(o)).map((o) => [o.mo, o]));
  const jobOf = new Map(jobs.filter((j) => j.doneQty < j.qty).map((j) => [j.id, j]));
  const jobOn = (r: { mo: string; item: string }): (FloorJob & { ral: string | null }) | null => {
    const id = manualIdOf(r.mo);
    if (id !== null) {
      const j = jobOf.get(id);
      // as every list names it: its title, or a sheet job's sheet
      return j ? { mo: null, line: null, label: jobName(j) || "Sheet job", ral: null } : null;
    }
    const o = orderOf.get(r.mo);
    return o ? { mo: o.mo, line: isLvItem(r.item) ? "LV" : "TR", label: o.mo, ral: ralCode(o.colorRal) } : null;
  };
  const crewOf = new Map(crew.map((c) => [c.machineId, c._count._all]));
  const doneOf = new Map(done.map((d) => [d.machineId, d._sum.qty ?? 0]));
  return {
    planned: settings.machinePlanning,
    machines: floorMachines(machines.map((m) => {
      const stop = stops.find((s) => s.machineId === m.id);
      return {
        code: m.code, name: m.name, dept: m.dept, center: m.center,
        running: running.filter((r) => r.machineId === m.id).flatMap((r) => jobOn(r) ?? []),
        stop: stop ? { hours: elapsedStopHours(stop, now), reason: downtimeLabel(stop.reasonCode, stop.reason) || null } : null,
        crew: shifts ? crewOf.get(m.id) ?? 0 : null,
        doneToday: Math.max(0, doneOf.get(m.id) ?? 0),
      };
    }), settings.machinePlanning),
  };
}

/** The people in today, a bay — null for a bay whose roster is not saved yet. */
export async function getFloorCrew(): Promise<Record<FloorZone, number | null>> {
  const rows = await prisma.shiftEntry.groupBy({ by: ["dept", "center", "present"], where: { date: factoryToday() }, _count: { _all: true } });
  return crewByZone(rows.map((r) => ({ dept: r.dept, center: r.center, present: r.present, people: r._count._all })));
}

/** What of today the 3D Floor shows an account, by the screens hidden from it (floorTodaySeen): the machines —
 *  null without the Machines worklist — and the bays' people — null without Shifts, as are the stops and crews. */
export async function getFloorToday(hidden: ReadonlySet<string>): Promise<{ machines: FloorMachine[] | null; planned: boolean; crew: Record<FloorZone, number | null> | null }> {
  const sees = floorTodaySeen(hidden);
  const [data, crew] = await Promise.all([sees.machines ? getFloorMachines({ shifts: sees.shifts }) : null, sees.shifts ? getFloorCrew() : null]);
  return { machines: data?.machines ?? null, planned: data?.planned ?? false, crew };
}
