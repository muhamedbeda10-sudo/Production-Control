import "server-only";
import { prisma } from "@/lib/db";
import { factoryToday } from "@/lib/domain/dates";
import { downtimeLabel } from "@/lib/domain/downtime";
import { elapsedStopHours } from "@/lib/domain/downtimePeriods";
import type { FloorZone } from "@/lib/domain/floor3d";
import { crewByZone, floorMachines, floorTodaySeen, type FloorMachine } from "@/lib/domain/floorMachines";

// The 3D FLOOR's machines and people (/floor): what each active machine
// stands at now — the stop open on it — who the shift log put on it today,
// what was recorded done on it today, and the people each bay has in today.
// Read off the downtime's, the shift log's and the ledger's own rows. Read only.

/** Every active machine as the records have it now. The stops and the crews are the shift log's: read only for
 *  an account that sees Shifts (`shifts`) — without them a machine is never stopped. */
export async function getFloorMachines({ shifts }: { shifts: boolean }): Promise<FloorMachine[]> {
  const today = factoryToday();
  const now = new Date();
  const [machines, stops, crew, done] = await Promise.all([
    prisma.machine.findMany({ where: { active: true }, orderBy: [{ dept: "asc" }, { sortOrder: "asc" }, { code: "asc" }] }),
    shifts ? prisma.machineDowntime.findMany({ where: { isOpen: true, machineId: { not: null } }, orderBy: { createdAt: "asc" } }) : [],
    shifts ? prisma.shiftEntry.groupBy({ by: ["machineId"], where: { date: today, present: true, machineId: { not: null } }, _count: { _all: true } }) : [],
    prisma.handoverEntry.groupBy({ by: ["machineId"], where: { date: today, machineId: { not: null } }, _sum: { qty: true } }),
  ]);
  const crewOf = new Map(crew.map((c) => [c.machineId, c._count._all]));
  const doneOf = new Map(done.map((d) => [d.machineId, d._sum.qty ?? 0]));
  // no machine is planned: only a stop gives a machine a state
  return floorMachines(machines.map((m) => {
    const stop = stops.find((s) => s.machineId === m.id);
    return {
      code: m.code, name: m.name, dept: m.dept, center: m.center,
      running: [],
      stop: stop ? { hours: elapsedStopHours(stop, now), reason: downtimeLabel(stop.reasonCode, stop.reason) || null } : null,
      crew: shifts ? crewOf.get(m.id) ?? 0 : null,
      doneToday: Math.max(0, doneOf.get(m.id) ?? 0),
    };
  }), false);
}

/** The people in today, a bay — null for a bay whose roster is not saved yet. */
export async function getFloorCrew(): Promise<Record<FloorZone, number | null>> {
  const rows = await prisma.shiftEntry.groupBy({ by: ["dept", "center", "present"], where: { date: factoryToday() }, _count: { _all: true } });
  return crewByZone(rows.map((r) => ({ dept: r.dept, center: r.center, present: r.present, people: r._count._all })));
}

/** What of today the 3D Floor shows an account, by the screens hidden from it (floorTodaySeen): the machines,
 *  and the bays' people — null without Shifts, as are the stops and crews. */
export async function getFloorToday(hidden: ReadonlySet<string>): Promise<{ machines: FloorMachine[]; crew: Record<FloorZone, number | null> | null }> {
  const sees = floorTodaySeen(hidden);
  const [machines, crew] = await Promise.all([getFloorMachines({ shifts: sees.shifts }), sees.shifts ? getFloorCrew() : null]);
  return { machines, crew };
}
