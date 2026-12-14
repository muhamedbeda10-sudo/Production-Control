import "server-only";
import { prisma } from "@/lib/db";
import { isWorkCentre, machineWorkCentre, type WorkCentre } from "@/lib/domain/shifts";
import { toISODate } from "@/lib/domain/dates";
import { downtimeHoursInRange, downtimeWindowWhere, elapsedStopHours, stopSpanInWindow } from "@/lib/domain/downtimePeriods";

// The machine stops of a day, as the shift log records them: which machine,
// how long, and why — one of the plant's codes (lib/domain/downtime.ts).

export interface DowntimeRowDTO {
  id: number;
  machineId: number | null;
  machineCode: string;
  machineName: string;
  dept: string;
  centre: WorkCentre | null;
  hours: number;
  reasonCode: string | null;
  reason: string | null;
  recordedBy: string | null;
  startTime?: string | null;
  endTime?: string | null;
  endsNextDay?: boolean;
  isOpen?: boolean;
  dateISO?: string;
  endDateISO?: string | null;
  storedHours?: number;
  dayHours?: number;
}

export interface DowntimeMachine {
  id: number;
  code: string;
  name: string;
  dept: string;
  centre: WorkCentre | null;
}

export interface DowntimeDay {
  dateISO: string;
  rows: DowntimeRowDTO[];
  /** The active machines a stop can be recorded on, by department and order. */
  machines: DowntimeMachine[];
  asOf?: string;
}

export async function getDowntimeDay(dateISO: string): Promise<DowntimeDay> {
  const now = new Date();
  const [rows, machines] = await Promise.all([
    prisma.machineDowntime.findMany({ where: downtimeWindowWhere(dateISO, dateISO), include: { machine: true }, orderBy: [{ isOpen: "desc" }, { createdAt: "asc" }] }),
    prisma.machine.findMany({ where: { active: true }, orderBy: [{ dept: "asc" }, { sortOrder: "asc" }, { code: "asc" }] }),
  ]);
  return {
    dateISO,
    asOf: now.toISOString(),
    rows: rows.map((r) => ({
      id: r.id, machineId: r.machineId, machineCode: r.machine?.code ?? r.customName ?? "Unlisted equipment", machineName: r.machine?.name ?? "Unlisted equipment", dept: r.machine?.dept ?? r.customDept ?? "",
      centre: r.machine ? machineWorkCentre(r.machine.dept, r.machine.center) : r.customCentre && isWorkCentre(r.customCentre) ? r.customCentre : null,
      hours: elapsedStopHours(r, now), storedHours: r.hours, dayHours: downtimeHoursInRange(r, dateISO, dateISO, now), reasonCode: r.reasonCode, reason: r.reason, recordedBy: r.recordedBy,
      startTime: r.startTime, endTime: r.endTime, endsNextDay: r.endsNextDay,
      isOpen: r.isOpen, dateISO: toISODate(r.date), endDateISO: r.endDate ? toISODate(r.endDate) : null,
    })),
    machines: machines.map((m) => ({ id: m.id, code: m.code, name: m.name, dept: m.dept, centre: machineWorkCentre(m.dept, m.center) })),
  };
}

/** The machine-hours lost to stops in a window (factory days), each with its department and machine (the stops' Pareto:
 *  the assistant's get_delay_pareto, the weekly summary). */
export async function stopHoursIn(fromISO: string, toISO: string, now: Date) {
  return (await stopHoursByWindow([{ from: fromISO, to: toISO }], now))[0];
}

/** The same for several windows from one read (the week's summary's weeks, #532): each window's stops, cut to it. */
export async function stopHoursByWindow(windows: readonly { from: string; to: string }[], now: Date) {
  if (!windows.length) return [];
  const from = windows.map((w) => w.from).sort()[0];
  const to = windows.map((w) => w.to).sort().at(-1)!;
  const rows = await prisma.machineDowntime.findMany({
    where: downtimeWindowWhere(from, to),
    select: { date: true, hours: true, startTime: true, endTime: true, endsNextDay: true, isOpen: true, endDate: true, reasonCode: true, reason: true, customDept: true, customName: true, machine: { select: { dept: true, code: true } } },
  });
  return windows.map((w) => rows.map((r) => ({
    dept: r.machine?.dept ?? r.customDept ?? "",
    reasonCode: r.reasonCode,
    reason: r.reason,
    hours: downtimeHoursInRange(r, w.from, w.to, now),
    span: stopSpanInWindow(r, w.from, w.to, now),
    machine: r.machine?.code ?? r.customName ?? "Unlisted",
  })).filter((r) => r.hours > 0));
}
