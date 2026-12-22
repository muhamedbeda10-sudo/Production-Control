import "server-only";
import { Prisma, type MachineDowntime } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePerm } from "@/lib/server/auth";
import { refusalOf, UserError } from "@/lib/server/errors";
import { shiftPermKey } from "@/lib/domain/permissions";
import { factoryDayISO, factoryWallClockMs, parseISODate, toISODate, factoryToday } from "@/lib/domain/dates";
import { deptCentre, isRosterDept, workerCentres } from "@/lib/domain/shifts";
import { MAX_STOP_HOURS, isDowntimeCode, stopHours, stopTiming } from "@/lib/domain/downtime";
import { downtimeHoursInRange, stopPeriodBounds, type StopPeriod } from "@/lib/domain/downtimePeriods";
import type { addDowntimeSchema, updateDowntimeSchema, StopForm } from "@/lib/schemas/downtime";
import type { z } from "zod";

// The machine stops' writes (Shifts → stops), one place for the page's actions (app/records/downtimeActions.ts) and the
// API's cards (lib/server/ai/tools/floorActions.ts, #633): who may record them (the department's shift key), the stop's
// rules (an open stop holds its equipment, no overlap, no more than a day), and the Serializable write.

export type AddStopForm = z.output<typeof addDowntimeSchema>;
export type UpdateStopForm = z.output<typeof updateDowntimeSchema>;

/** A stop saved: its id, its hours, and whether it is still open. */
export type DowntimeSaved = { id: number; hours: number; isOpen?: true };

type Target = { fields: { machineId: number } | { machineId: null; customName: string; customDept: string; customCentre: string | null }; label: string; dept: string; by: string | null; active: boolean };
/** The department's shift-log key, asked of whoever records a stop there (its refusal: `forbidden`). */
async function deptGuard(dept: string) {
  const guard = await requirePerm(shiftPermKey(dept));
  if (guard.error) throw new UserError(guard.error, "forbidden");
  return guard;
}
async function machineGuard(machineId: number): Promise<Target> {
  const machine = await prisma.machine.findUnique({ where: { id: machineId } });
  if (!machine) throw new UserError("That machine is not on the list — reload the page.", "stale");
  if (!isRosterDept(machine.dept)) throw new UserError(`${machine.name} belongs to no department the shift log records.`);
  const guard = await deptGuard(machine.dept);
  return { fields: { machineId }, label: machine.name, dept: machine.dept, by: guard.user?.name ?? null, active: machine.active };
}
async function customGuard(name: string, dept: string, centre: string): Promise<Target> {
  const customName = name.trim().replace(/\s+/g, " ");
  if (!customName || customName.length > 120) throw new UserError("Give the equipment's name (up to 120 characters).");
  if (!isRosterDept(dept)) throw new UserError("Choose this equipment's department.");
  const guard = await deptGuard(dept);
  const centres = workerCentres(dept);
  if (centres && !centres.some((c) => c === centre)) throw new UserError("Choose the equipment's work centre.");
  const customCentre = centres ? centre : deptCentre(dept);
  return { fields: { machineId: null, customName, customDept: dept, customCentre }, label: customName, dept, by: guard.user?.name ?? null, active: true };
}
async function targetOf(f: { machineId: string | null; customName: string | null; customDept: string | null; customCentre: string | null }) {
  const id = (f.machineId ?? "").trim();
  const name = f.customName ?? "";
  if (id === "custom" || (!id && name.trim())) return customGuard(name, f.customDept ?? "", f.customCentre ?? "");
  if (name.trim()) throw new UserError("Choose a listed machine or a named unlisted asset, not both.");
  const machineId = Number(id);
  if (Number.isInteger(machineId) && machineId > 0) return machineGuard(machineId);
  throw new UserError("Pick the equipment that stopped.");
}
async function targetOfRow(row: MachineDowntime) {
  return row.machineId !== null ? machineGuard(row.machineId) : customGuard(row.customName ?? "", row.customDept ?? "", row.customCentre ?? "");
}
function equipmentWhere(target: Target): Prisma.MachineDowntimeWhereInput {
  const f = target.fields;
  return f.machineId !== null ? { machineId: f.machineId } : { machineId: null, customDept: f.customDept, customName: { equals: f.customName, mode: "insensitive" } };
}
type Duration = { hours: number; startTime?: string | null; endTime?: string | null; endsNextDay?: boolean; isOpen?: boolean; endDate?: Date | null; shift?: string | null };
/** The stop's duration from its form; a duration the rules refuse throws its sentence. */
function durationOf(fd: StopForm, date: Date): Duration {
  const d = durationOrRefusal(fd, date);
  if ("error" in d) throw new UserError(d.error);
  return d;
}
function durationOrRefusal(fd: StopForm, date: Date): Duration | { error: string } {
  const start = (fd.startTime ?? "").trim(), end = (fd.endTime ?? "").trim();
  const dateISO = toISODate(date), nowWall = factoryWallClockMs(new Date());
  if (start || end) {
    const openFlag = fd.isOpen;
    if (openFlag !== null && !["true", "false", "on", ""].includes(String(openFlag))) return { error: "Choose whether the stop is still open." };
    const isOpen = !end;
    if (isOpen) {
      if (openFlag === "false") return { error: "Give the actual end time, or mark the stop as still open." };
      const bounds = stopPeriodBounds({ date, hours: 0, startTime: start, isOpen: true });
      if (!bounds || bounds.start > nowWall) return { error: "Give a valid start time that has already happened." };
      return { hours: 0, startTime: start, endTime: null, endsNextDay: false, isOpen: true, endDate: null, shift: null };
    }
    if (openFlag === "true" || openFlag === "on") return { error: "An open stop has no end time. Clear To or mark it resolved." };
    const explicitEnd = (fd.endDate ?? "").trim();
    if (explicitEnd) {
      const endDate = parseISODate(explicitEnd);
      const bounds = endDate ? stopPeriodBounds({ date, hours: 0, startTime: start, endTime: end, endDate }) : null;
      if (!bounds || bounds.end > nowWall) return { error: "Give an actual end date/time after the start and no later than now." };
      return { hours: (bounds.end - bounds.start) / 3600000, startTime: start, endTime: end, endsNextDay: explicitEnd > dateISO, isOpen: false, endDate: endDate!, shift: null };
    }
    // Previously supported short clock-range calls retain their original booking.
    const flag = fd.endsNextDay;
    if (flag !== null && !["true", "false", "on", ""].includes(String(flag))) return { error: "Choose whether the end is on the next day." };
    const timing = stopTiming(start, end, flag === null ? undefined : flag === "true" || flag === "on");
    return timing ? { hours: timing.hours, startTime: start, endTime: end, endsNextDay: timing.endsNextDay, isOpen: false, shift: null } : { error: "Choose valid start/end times, after the start and within 24 hours, or give an explicit end date." };
  }
  if (fd.isOpen === "true" || fd.isOpen === "on") return { error: "Give the open stop's start time." };
  if (fd.endsNextDay === "true" || fd.endsNextDay === "on") return { error: "Give both clock times for a next-day end." };
  // no clock time on the paper (Beda 16-12): the duration and the shift only
  const shift = (fd.shift ?? "").trim();
  if (shift && shift !== "Day" && shift !== "Night") return { error: "The shift is Day or Night." };
  const hours = stopHours(Number((fd.hours ?? "").trim()));
  if (!Number.isFinite(hours) || hours <= 0) return { error: "Give a start time (leave To blank while open), or its duration (a quarter of an hour at least) and shift." };
  if (hours > MAX_STOP_HOURS) return { error: `A machine cannot stand more than ${MAX_STOP_HOURS} hours in a day.` };
  return { hours, startTime: null, endTime: null, endsNextDay: false, isOpen: false, endDate: null, shift: shift || null };
}
/** Why it stopped: a listed reason and a note of up to 200 characters. */
function reasonOf(fd: StopForm) {
  const reasonCode = fd.reasonCode ?? "";
  if (!isDowntimeCode(reasonCode)) throw new UserError("Pick why it stopped.");
  return { reasonCode, reason: (fd.reason ?? "").trim().slice(0, 200) || null };
}
/** A save that met another at the same moment (a Serializable transaction's P2034) is refused as stale. */
async function serializable<T>(run: () => Promise<T>, text: string): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034") throw new UserError(text, "stale");
    throw e;
  }
}
/** An open incident reserves its equipment until resolved; closed multi-day repairs are checked across their whole span. */
async function checkStop(tx: Prisma.TransactionClient, target: Target, date: Date, duration: Duration, excludeId?: number) {
  const equipment = equipmentWhere(target), exclude = excludeId ? { id: { not: excludeId } } : {};
  const before = await tx.machineDowntime.aggregate({ where: { date, ...equipment, ...exclude }, _sum: { hours: true } });
  const proposed: StopPeriod = { date, ...duration }, bounds = stopPeriodBounds(proposed);
  const upper = duration.isOpen ? factoryToday() : duration.endDate ?? new Date(date.getTime() + (duration.endsNextDay ? 86400000 : 0));
  const rows = await tx.machineDowntime.findMany({ where: { ...equipment, ...exclude, date: { lte: upper }, OR: [{ isOpen: true }, { endDate: { gte: date } }, { date: { gte: new Date(date.getTime() - 86400000) } }] }, select: { date: true, hours: true, startTime: true, endTime: true, endsNextDay: true, isOpen: true, endDate: true } });
  const now = new Date();
  const bookedToday = rows.length ? rows.reduce((sum, row) => sum + downtimeHoursInRange(row, toISODate(date), toISODate(date), now), 0) : before._sum.hours ?? 0;
  if (!duration.isOpen && !duration.endDate && bookedToday + duration.hours > MAX_STOP_HOURS + 1e-8) return `${target.label} already has ${bookedToday} h of stops that day — the total would be more than the day.`;
  for (const row of rows) {
    const other = stopPeriodBounds(row);
    if (bounds && other && bounds.start < other.end && bounds.end > other.start) return "This equipment already has an overlapping or open stop. Resolve or edit that record first.";
    if (!bounds && row.isOpen && row.date <= date) return "This equipment has an open stop on this day. Resolve it before adding duration-only records.";
  }
  if (bounds) {
    const legacyDays = new Set(rows.filter((r) => !r.startTime).map((r) => toISODate(r.date)));
    for (const day of legacyDays) {
      const total = downtimeHoursInRange(proposed, day, day, now) + rows.reduce((sum, row) => sum + downtimeHoursInRange(row, day, day, now), 0);
      if (total > MAX_STOP_HOURS + 1e-8) return "This equipment's known durations would exceed 24 hours on a day within that range.";
    }
  }
  return null;
}
/** A new stop read and judged (the day, its duration, its reason, the equipment and the person's key); refused: throws. */
async function newStop(fd: AddStopForm) {
  const dateISO = (fd.date ?? "").trim(), date = parseISODate(dateISO);
  if (!date) throw new UserError("Pick a day.");
  if (dateISO > factoryDayISO(new Date())) throw new UserError("That day has not come yet.");
  const duration = durationOf(fd, date);
  if (!duration.startTime && !duration.shift) throw new UserError("A stop with no clock time needs its shift (Day or Night).");
  const { reasonCode, reason } = reasonOf(fd);
  const target = await targetOf(fd);
  if (!target.active) throw new UserError(`${target.label} is retired — record the stop on it as unlisted equipment.`);
  return { date, duration, reasonCode, reason, target, recordingId: await paperOf(fd.paper ?? null) };
}

/** The paper a stop was read from (#969): a recording of papers, else refused; none sent: null. */
async function paperOf(sent: string | null): Promise<number | null> {
  if (!sent?.trim()) return null;
  const id = Number(sent);
  const rec = Number.isInteger(id) && id > 0 ? await prisma.trackRecording.findUnique({ where: { id }, select: { kind: true } }) : null;
  if (rec?.kind !== "papers") throw new UserError(`No recorded paper #${sent}: send the recording of the paper the stop was read from (get_day_papers), or none.`);
  return id;
}

/** Why `addStop` would refuse this stop now, or null (a card's review; nothing is written). */
export async function addStopRefusal(fd: AddStopForm): Promise<string | null> {
  let rule: string | null = null;
  const refused = await refusalOf(async () => {
    const st = await newStop(fd);
    rule = await checkStop(prisma, st.target, st.date, st.duration);
  });
  return refused ?? rule;
}

/** Record a stop as Shifts does: the department's shift key of the person, the stop's rules, under a Serializable write. */
export async function addStop(fd: AddStopForm): Promise<DowntimeSaved> {
  const { date, duration, reasonCode, reason, target, recordingId } = await newStop(fd);
  return serializable(() => prisma.$transaction(async (tx) => {
    const error = await checkStop(tx, target, date, duration);
    if (error) throw new UserError(error);
    const row = await tx.machineDowntime.create({ data: { date, ...target.fields, ...duration, reasonCode, reason, recordedBy: target.by, recordingId } });
    return { id: row.id, hours: duration.hours, ...(duration.isOpen ? { isOpen: true as const } : {}) };
  }, { isolationLevel: "Serializable" }), "Someone changed this equipment's stops at the same moment — reload and try again.");
}

/** Delete a stop (the department's shift key). */
export async function deleteStop(id: number) {
  const row = await prisma.machineDowntime.findUnique({ where: { id } });
  if (!row) throw new UserError("That stop is already gone — reload the page.", "stale");
  await targetOfRow(row);
  const { count } = await prisma.machineDowntime.deleteMany({ where: { id } });
  if (!count) throw new UserError("That stop is already gone — reload the page.", "stale");
  return { id };
}
/** Machine/name/department and factory day stay attached to the original record. */
export async function updateStop(fd: UpdateStopForm): Promise<DowntimeSaved> {
  const { id } = fd;
  const row = await prisma.machineDowntime.findUnique({ where: { id } });
  if (!row) throw new UserError("That stop is already gone — reload the page.", "stale");
  const target = await targetOfRow(row);
  if (row.date.toISOString().slice(0, 10) > factoryDayISO(new Date())) throw new UserError("That day has not come yet.");
  const original = { isOpen: row.isOpen ?? false, endDate: row.endDate ?? null, hours: row.hours, reasonCode: row.reasonCode, reason: row.reason, startTime: row.startTime ?? null, endTime: row.endTime ?? null, endsNextDay: row.endsNextDay ?? false };
  let before: Partial<Omit<typeof original, "endDate">> & { endDate?: string | null };
  try { before = JSON.parse(fd.before ?? ""); } catch { throw new UserError("Reload this stop before editing it.", "stale"); }
  if (!before || before.hours !== row.hours || before.reasonCode !== row.reasonCode || before.reason !== row.reason || (before.startTime ?? null) !== original.startTime || (before.endTime ?? null) !== original.endTime || (before.endsNextDay ?? false) !== original.endsNextDay || (before.isOpen ?? false) !== original.isOpen || (before.endDate ?? null) !== (row.endDate ? toISODate(row.endDate) : null)) throw new UserError("This stop changed since you opened it. Reload before saving.", "stale");
  const keepLegacyHours = !row.startTime && !(fd.startTime ?? "").trim() && !(fd.endTime ?? "").trim() && !["true", "on"].includes(String(fd.endsNextDay)) && Number(fd.hours) === row.hours && row.hours > 0 && row.hours <= MAX_STOP_HOURS;
  const keptShift = (fd.shift ?? "").trim();
  if (keepLegacyHours && keptShift && keptShift !== "Day" && keptShift !== "Night") throw new UserError("The shift is Day or Night.");
  const duration: Duration = keepLegacyHours ? { hours: row.hours, ...(keptShift ? { shift: keptShift } : {}) } : durationOf(fd, row.date);
  if (row.isOpen && !duration.isOpen && duration.startTime && !duration.endDate) {
    duration.endDate = new Date(row.date.getTime() + (duration.endsNextDay ? 86400000 : 0));
    duration.isOpen = false;
  }
  const resolution = stopPeriodBounds({ date: row.date, ...duration });
  if (row.isOpen && !duration.isOpen && (!resolution || resolution.end > factoryWallClockMs(new Date()))) throw new UserError("Give an actual resolution after the start and no later than now.");
  // clock times taken off (the paper gave none, Beda 16-12): the duration and the shift stay
  if (row.startTime && !duration.startTime && !duration.shift) throw new UserError("A stop with no clock time needs its shift (Day or Night).");
  const { reasonCode, reason } = reasonOf(fd);
  return serializable(() => prisma.$transaction(async (tx) => {
    const error = await checkStop(tx, target, row.date, duration, id);
    if (error) throw new UserError(error);
    const done = await tx.machineDowntime.updateMany({ where: { id, date: row.date, machineId: row.machineId, customName: row.customName ?? null, customDept: row.customDept ?? null, customCentre: row.customCentre ?? null, ...original }, data: { ...duration, reasonCode, reason, recordedBy: target.by } });
    if (!done.count) throw new UserError("This stop changed or was deleted. Reload before saving.", "stale");
    return { id, hours: duration.hours, ...(duration.isOpen ? { isOpen: true as const } : {}) };
  }, { isolationLevel: "Serializable" }), "The equipment's stops changed at the same time. Reload and try again.");
}
